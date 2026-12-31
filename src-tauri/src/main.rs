// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() == 3 && args[1] == "--nightingale-mcp-stdio" {
        if nightingale_lib::components::ai_assistant::mcp_server::run_stdio_bridge_cli(&args[2])
            .is_err()
        {
            std::process::exit(1);
        }
        return;
    }
    nightingale_lib::run()
}
