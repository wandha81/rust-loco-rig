use loco_rig_chat::app::App;
use loco_rs::{
    app::Hooks,
    boot::{start, ServeParams, StartMode},
    environment::{resolve_from_env, Environment},
    logger, Result,
};

#[tokio::main]
async fn main() -> Result<()> {
    let environment = Environment::from(resolve_from_env());
    let config = App::load_config(&environment).await?;
    let boot = App::boot(StartMode::ServerOnly, &environment, config).await?;
    let serve_params = ServeParams {
        port: boot.app_context.config.server.port,
        binding: boot.app_context.config.server.binding.clone(),
    };

    if !App::init_logger(&boot.app_context)? {
        logger::init::<App>(&boot.app_context.config.logger)?;
    }

    start::<App>(boot, serve_params, true).await
}
