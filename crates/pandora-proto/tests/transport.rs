use pandora_proto::{
    connect, listen, ErrorBody, ErrorCode, Event, Message, ProtoError, Request, Response,
    MAX_LINE_BYTES,
};
use serde_json::{json, Value};

fn test_endpoint(name: &str) -> String {
    let pid = std::process::id();
    #[cfg(windows)]
    {
        format!("pandora-test-{pid}-{name}")
    }
    #[cfg(unix)]
    {
        std::env::temp_dir()
            .join(format!("pandora-test-{pid}-{name}.sock"))
            .to_string_lossy()
            .into_owned()
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn request_response_and_event_round_trip() {
    let ep = test_endpoint("rr");
    let listener = listen(&ep).await.unwrap();
    let server = tokio::spawn(async move {
        let mut conn = listener.accept().await.unwrap();
        let Some(Message::Request(req)) = conn.recv().await.unwrap() else {
            panic!("expected request");
        };
        assert_eq!(req.id, 7);
        assert_eq!(req.method, "ping");
        conn.send(&Message::Response(Response::ok(
            req.id,
            json!({"pong": true}),
        )))
        .await
        .unwrap();
        conn.send(&Message::Event(Event::new("status", json!({}))))
            .await
            .unwrap();
    });

    let mut client = connect(&ep).await.unwrap();
    client
        .send(&Message::Request(Request::new(7, "ping", Value::Null)))
        .await
        .unwrap();

    let Some(Message::Response(resp)) = client.recv().await.unwrap() else {
        panic!("expected response");
    };
    assert_eq!(resp.id, 7);
    assert_eq!(resp.result, Some(json!({"pong": true})));
    assert_eq!(resp.error, None);

    let Some(Message::Event(ev)) = client.recv().await.unwrap() else {
        panic!("expected event");
    };
    assert_eq!(ev.topic, "status");

    server.await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn split_allows_concurrent_read_and_write() {
    let ep = test_endpoint("split");
    let listener = listen(&ep).await.unwrap();
    let server = tokio::spawn(async move {
        let conn = listener.accept().await.unwrap();
        let (mut r, mut w) = conn.split();
        let Some(Message::Request(req)) = r.recv().await.unwrap() else {
            panic!("expected request");
        };
        w.send(&Message::Response(Response::err(
            req.id,
            ErrorBody::new(ErrorCode::UnknownMethod, "unknown"),
        )))
        .await
        .unwrap();
    });

    let conn = connect(&ep).await.unwrap();
    let (mut r, mut w) = conn.split();
    w.send(&Message::Request(Request::new(9, "missing", Value::Null)))
        .await
        .unwrap();
    let Some(Message::Response(resp)) = r.recv().await.unwrap() else {
        panic!("expected response");
    };
    assert_eq!(resp.id, 9);
    assert_eq!(
        resp.error,
        Some(ErrorBody::new(ErrorCode::UnknownMethod, "unknown"))
    );
    server.await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn unsupported_version_returns_error() {
    let ep = test_endpoint("ver2");
    let listener = listen(&ep).await.unwrap();
    let server = tokio::spawn(async move {
        let mut conn = listener.accept().await.unwrap();
        let err = conn.recv().await.unwrap_err();
        assert!(matches!(
            err,
            ProtoError::UnsupportedVersion {
                got: 2,
                expected: 1
            }
        ));
    });

    let mut client = connect(&ep).await.unwrap();
    client
        .send_raw(br#"{"v":2,"kind":"request","id":1,"method":"ping"}"#)
        .await
        .unwrap();
    client.send_raw(b"\n").await.unwrap();
    server.await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn clean_eof_returns_none() {
    let ep = test_endpoint("eof");
    let listener = listen(&ep).await.unwrap();
    let server = tokio::spawn(async move {
        let mut conn = listener.accept().await.unwrap();
        let msg = conn.recv().await.unwrap();
        assert!(msg.is_none());
    });

    let client = connect(&ep).await.unwrap();
    drop(client);
    server.await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn oversize_line_poisons_reader() {
    let ep = test_endpoint("oversize");
    let listener = listen(&ep).await.unwrap();
    let server = tokio::spawn(async move {
        let mut conn = listener.accept().await.unwrap();
        let err1 = conn.recv().await.unwrap_err();
        assert!(matches!(err1, ProtoError::TooLarge(_)));
        let err2 = conn.recv().await.unwrap_err();
        assert!(matches!(err2, ProtoError::Closed));
    });

    let mut client = connect(&ep).await.unwrap();
    let mut payload = vec![b'a'; MAX_LINE_BYTES + 128];
    payload.push(b'\n');
    client.send_raw(&payload).await.unwrap();
    server.await.unwrap();
}
