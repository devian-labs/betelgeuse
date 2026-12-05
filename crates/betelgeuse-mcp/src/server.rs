//! The MCP server: tools, the note resources and the instructions, over rmcp.

use crate::tools::{self, RESOURCE_PREFIX};
use crate::workspace::Workspace;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation, ListResourceTemplatesResult, ListResourcesResult,
    ListToolsResult, PaginatedRequestParams, ReadResourceRequestParams, ReadResourceResponse, ReadResourceResult, Resource, ResourceContents,
    ResourceTemplate, ServerCapabilities, ServerConfig, Tool, ToolAnnotations,
};
use rmcp::service::RequestContext;
use rmcp::{ErrorData, RoleServer, ServerHandler};
use serde_json::Value;
use std::sync::Arc;

#[derive(Clone)]
pub struct Server {
    pub workspace: Arc<Workspace>,
    pub read_only: bool,
}

/// Runs blocking file and git work off the async threads.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, ErrorData> {
    tokio::task::spawn_blocking(f).await.map_err(|e| ErrorData::internal_error(e.to_string(), None))
}

impl ServerHandler for Server {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().enable_resources().build())
            .with_server_info(Implementation::new("betelgeuse", env!("CARGO_PKG_VERSION")))
            .with_instructions(tools::INSTRUCTIONS)
    }

    async fn list_tools(&self, _request: Option<PaginatedRequestParams>, _context: RequestContext<RoleServer>) -> Result<ListToolsResult, ErrorData> {
        let tools = tools::definitions(self.read_only)
            .into_iter()
            .map(|d| {
                let schema = match d.schema {
                    Value::Object(map) => map,
                    _ => Default::default(),
                };
                let mut hints = ToolAnnotations::new();
                if d.read_only {
                    hints = hints.read_only(true);
                }
                if d.destructive {
                    hints = hints.destructive(true);
                }
                Tool::new(d.name, d.description, Arc::new(schema)).with_title(d.title).with_annotations(hints)
            })
            .collect();
        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(&self, request: CallToolRequestParams, context: RequestContext<RoleServer>) -> Result<CallToolResponse, ErrorData> {
        let agent = context.peer.peer_info().map(|p| p.client_info.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| "agent".into());
        let (workspace, read_only) = (self.workspace.clone(), self.read_only);
        let name = request.name.to_string();
        let args = request.arguments.unwrap_or_default();
        let result = blocking(move || tools::call(&workspace, read_only, &name, &args, &agent)).await?;
        Ok(match result {
            Ok(text) => CallToolResult::success(vec![ContentBlock::text(text)]),
            Err(reason) => CallToolResult::error(vec![ContentBlock::text(reason)]),
        }
        .into())
    }

    async fn list_resources(&self, _request: Option<PaginatedRequestParams>, _context: RequestContext<RoleServer>) -> Result<ListResourcesResult, ErrorData> {
        let workspace = self.workspace.clone();
        let notes = blocking(move || workspace.list()).await?;
        let resources = notes
            .into_iter()
            .map(|n| Resource::new(tools::note_uri(&n.path), n.title).with_description(n.path).with_mime_type("text/markdown"))
            .collect();
        Ok(ListResourcesResult::with_all_items(resources))
    }

    async fn list_resource_templates(&self, _request: Option<PaginatedRequestParams>, _context: RequestContext<RoleServer>) -> Result<ListResourceTemplatesResult, ErrorData> {
        let template = ResourceTemplate::new(format!("{RESOURCE_PREFIX}{{+path}}"), "note")
            .with_title("Betelgeuse note")
            .with_description("A note in the workspace as raw Markdown")
            .with_mime_type("text/markdown");
        Ok(ListResourceTemplatesResult::with_all_items(vec![template]))
    }

    async fn read_resource(&self, request: ReadResourceRequestParams, _context: RequestContext<RoleServer>) -> Result<ReadResourceResponse, ErrorData> {
        let workspace = self.workspace.clone();
        let uri = request.uri.clone();
        let text = blocking(move || tools::read_resource(&workspace, &uri)).await?.map_err(|e| ErrorData::resource_not_found(e, None))?;
        Ok(ReadResourceResult::new(vec![ResourceContents::text(text, request.uri).with_mime_type("text/markdown")]).into())
    }
}
