use async_trait::async_trait;
use loco_rs::{
    app::{AppContext, Hooks},
    bgworker::Queue,
    boot::{create_app, BootResult, StartMode},
    config::Config,
    controller::AppRoutes,
    environment::Environment,
    task::Tasks,
    Result,
};

use crate::{
    controllers,
    services::{
        ai::AiService,
        conversations::ConversationStore,
        ledger::Ledger,
        policy::Authorizer,
        tenancy::TenantRunIndex,
        workflow::RunStore,
    },
};

pub struct App;

#[async_trait]
impl Hooks for App {
    fn app_name() -> &'static str {
        env!("CARGO_CRATE_NAME")
    }

    fn app_version() -> String {
        env!("CARGO_PKG_VERSION").to_string()
    }

    async fn boot(
        mode: StartMode,
        environment: &Environment,
        config: Config,
    ) -> Result<BootResult> {
        create_app::<Self>(mode, environment, config).await
    }

    fn routes(_ctx: &AppContext) -> AppRoutes {
        AppRoutes::with_default_routes()
            .add_route(controllers::chat::routes())
            .add_route(controllers::runs::routes())
    }

    async fn after_context(ctx: AppContext) -> Result<AppContext> {
        // Loco's typed shared store keeps provider clients and conversation
        // state out of the request handlers and out of global statics.
        ctx.shared_store.insert(AiService::from_env());
        ctx.shared_store.insert(ConversationStore::default());
        ctx.shared_store.insert(RunStore::new());
        ctx.shared_store.insert(TenantRunIndex::new());
        ctx.shared_store.insert(Ledger::new());
        ctx.shared_store.insert(Authorizer::default_policy());
        Ok(ctx)
    }

    async fn connect_workers(_ctx: &AppContext, _queue: &Queue) -> Result<()> {
        Ok(())
    }

    fn register_tasks(_tasks: &mut Tasks) {}
}
