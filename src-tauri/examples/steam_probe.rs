#[path = "../src/steam.rs"]
mod steam;

#[tokio::main]
async fn main() {
    let mut failed = false;
    let mut links: Vec<String> = std::env::args().skip(1).collect();
    if links.is_empty() {
        links = [459033, 78810].into_iter().map(|id| format!("https://store.steampowered.com/points/shop/c/backgrounds/reward/{id}")).collect();
    }
    for url in links {
        let start = std::time::Instant::now();
        match steam::import(&url, steam::MaterialType::Static).await {
            Ok((result, files)) => {
                println!("{}", serde_json::to_string_pretty(&result).unwrap());
                for (handle, file) in files {
                    println!("{handle}: {} bytes", file.as_file().metadata().unwrap().len());
                }
            }
            Err(error) => {
                failed = true;
                eprintln!("{url}: {error}");
            }
        }
        println!("elapsed {:.2}s", start.elapsed().as_secs_f64());
    }
    if failed { std::process::exit(1); }
}
