use super::*;

#[test]
fn start_params_reads_agent_bypass_only_when_true() {
    let store = Store::open_in_memory().unwrap();
    let req = Request::new(1, "agent.start", json!({ "agent": "claude" }));

    let p = parse_start_params(&store, &req).unwrap();
    assert!(!p.opts.bypass);

    store
        .set_setting("agent.bypass.claude", &json!("true"))
        .unwrap();
    assert!(!parse_start_params(&store, &req).unwrap().opts.bypass);

    store
        .set_setting("agent.bypass.claude", &json!(false))
        .unwrap();
    assert!(!parse_start_params(&store, &req).unwrap().opts.bypass);

    store
        .set_setting("agent.bypass.claude", &json!(true))
        .unwrap();
    assert!(parse_start_params(&store, &req).unwrap().opts.bypass);

    let override_req = Request::new(
        2,
        "agent.start",
        json!({ "agent": "claude", "bypass": false }),
    );
    assert!(
        !parse_start_params(&store, &override_req)
            .unwrap()
            .opts
            .bypass
    );
}

#[tokio::test]
async fn agent_list_includes_chat_for_agy_and_claude() {
    let reg = Registry::builtin().unwrap();
    let store = Store::open_in_memory().unwrap();
    let resp = handle_list(&reg, &store, 1).await;
    let items = resp.result.unwrap();
    let arr = items.as_array().unwrap();
    let agy = arr.iter().find(|x| x["id"] == "agy").unwrap();
    assert_eq!(agy["chat"]["protocol"], "acp");
    assert_eq!(agy["chat"]["ack_required"], false);

    let claude = arr.iter().find(|x| x["id"] == "claude").unwrap();
    assert_eq!(claude["chat"]["protocol"], "claude_stream");
    assert_eq!(claude["chat"]["ack_required"], true);
    assert_eq!(claude["chat"]["ack"], false);
    assert!(!claude["chat"]["models"].as_array().unwrap().is_empty());
    assert!(!claude["effort_values"].as_array().unwrap().is_empty());
}
