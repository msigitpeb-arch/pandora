use std::path::Path;

use tokio::io::{AsyncRead, AsyncWrite};
use tokio::sync::mpsc;

use super::acp::AcpAdapter;
use super::acp_config::apply_saved_acp_options;
use super::adapter::{AdapterEvent, ProtocolAdapter, StartInfo};
use super::claude::ClaudeStreamAdapter;
use super::codex::CodexAdapter;
use super::history::read_setting_str;
use crate::agents::spec::Protocol;
use crate::agents::AgentSpec;
use crate::rpc_agent::resolve_effective_agent_bypass;
use crate::store::orchestrator::Orchestrator;
use crate::store::Store;
use crate::CoreError;

type ConnectResult = (
    ProtocolAdapter,
    StartInfo,
    mpsc::Receiver<AdapterEvent>,
    Option<String>,
);

pub(super) async fn connect_by_protocol<R, W>(
    store: &Store,
    orch: &Orchestrator,
    spec: &AgentSpec,
    reader: R,
    writer: W,
    cwd: &Path,
    claude_session_id: Option<String>,
) -> Result<ConnectResult, CoreError>
where
    R: AsyncRead + Unpin + Send + 'static,
    W: AsyncWrite + Unpin + Send + 'static,
{
    let model = read_setting_str(store, &format!("orch.{}.model", orch.id));
    let effort = read_setting_str(store, &format!("orch.{}.effort", orch.id));
    match spec.structured.as_ref().map(|s| s.protocol) {
        Some(Protocol::ClaudeStream) => Ok(connect_claude(
            reader,
            writer,
            spec,
            claude_session_id,
            model,
            effort,
        )),
        Some(Protocol::CodexAppServer) => {
            connect_codex(store, spec, reader, writer, cwd, orch, model, effort).await
        }
        _ => connect_acp(store, spec, reader, writer, cwd, orch).await,
    }
}

fn connect_claude<R, W>(
    reader: R,
    writer: W,
    spec: &AgentSpec,
    claude_session_id: Option<String>,
    model: Option<String>,
    effort: Option<String>,
) -> ConnectResult
where
    R: AsyncRead + Unpin + Send + 'static,
    W: AsyncWrite + Unpin + Send + 'static,
{
    let (claude, info, rx) =
        ClaudeStreamAdapter::connect(reader, writer, spec, claude_session_id, model, effort);
    (ProtocolAdapter::ClaudeStream(claude), info, rx, None)
}

#[allow(clippy::too_many_arguments)]
async fn connect_codex<R, W>(
    store: &Store,
    spec: &AgentSpec,
    reader: R,
    writer: W,
    cwd: &Path,
    orch: &Orchestrator,
    model: Option<String>,
    effort: Option<String>,
) -> Result<ConnectResult, CoreError>
where
    R: AsyncRead + Unpin + Send + 'static,
    W: AsyncWrite + Unpin + Send + 'static,
{
    let bypass = resolve_effective_agent_bypass(store, &spec.id, Some(orch.id));
    let (codex, info, rx) = CodexAdapter::connect(
        reader,
        writer,
        spec,
        cwd,
        orch.agent_session_id.as_deref(),
        model,
        effort,
        bypass,
    )
    .await?;
    Ok((ProtocolAdapter::CodexAppServer(codex), info, rx, None))
}

async fn connect_acp<R, W>(
    store: &Store,
    spec: &AgentSpec,
    reader: R,
    writer: W,
    cwd: &Path,
    orch: &Orchestrator,
) -> Result<ConnectResult, CoreError>
where
    R: AsyncRead + Unpin + Send + 'static,
    W: AsyncWrite + Unpin + Send + 'static,
{
    let (acp, mut info, rx) =
        AcpAdapter::connect(reader, writer, cwd, orch.agent_session_id.as_deref()).await?;
    let notice =
        apply_saved_acp_options(store, orch.id, &spec.name, &acp, &mut info.capabilities).await?;
    Ok((ProtocolAdapter::Acp(acp), info, rx, notice))
}
