//! Built-in catalog of the 100+ most popular PC games with exact executable names
//! and official cover artwork URLs. Guarantees accurate process detection (fixing
//! helper binaries like `vconsole2.exe` in CS2) and instant covers for Steam, Epic,
//! Riot, Battle.net, and custom games.

use serde::Serialize;

#[derive(Debug, Clone, Copy)]
pub struct FamousGameDef {
    pub steam_appid: Option<&'static str>,
    pub name: &'static str,
    pub exe_name: &'static str,
    pub recommended_profile: &'static str,
    pub custom_cover: Option<&'static str>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FamousGameCatalogItem {
    pub name: String,
    pub exe_name: String,
    pub cover_url: Option<String>,
    pub recommended_profile: String,
}

pub fn steam_cover(appid: &str) -> String {
    format!("https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{appid}/header.jpg")
}

impl FamousGameDef {
    pub fn cover_url(&self) -> Option<String> {
        if let Some(url) = self.custom_cover {
            return Some(url.to_string());
        }
        self.steam_appid.map(steam_cover)
    }
}

/// Top 130+ most played & trending PC games (2025-2026 Hype, FPS, MOBA, Battle Royale, RPG, Survival, Racing, Indie)
pub const FAMOUS_GAMES: &[FamousGameDef] = &[
    // --- 2025-2026 Viral Hits & Trending Hype ---
    FamousGameDef { steam_appid: Some("4262460"), name: "ROB RUN", exe_name: "rob run.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("3241660"), name: "R.E.P.O.", exe_name: "repo.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("3164500"), name: "Schedule I", exe_name: "schedule i.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("4115450"), name: "Phantom Blade Zero", exe_name: "phantombladezero.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2868840"), name: "Slay the Spire 2", exe_name: "slaythespire2.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1808500"), name: "ARC Raiders", exe_name: "pioneergame.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("3527290"), name: "PEAK", exe_name: "peak.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1903340"), name: "Clair Obscur: Expedition 33", exe_name: "sandfall-win64-shipping.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2622380"), name: "ELDEN RING NIGHTREIGN", exe_name: "nightreign.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1030300"), name: "Hollow Knight: Silksong", exe_name: "hollow knight silksong.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("3017860"), name: "DOOM: The Dark Ages", exe_name: "doomthedarkages.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1172710"), name: "Dune: Awakening", exe_name: "dunesandbox-win64-shipping.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2001120"), name: "Split Fiction", exe_name: "splitfiction.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2507950"), name: "Delta Force", exe_name: "deltaforceclient-win64-shipping.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("3240220"), name: "Grand Theft Auto V Enhanced", exe_name: "gta5_enhanced.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2943650"), name: "FragPunk", exe_name: "fragpunk.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1643320"), name: "S.T.A.L.K.E.R. 2: Heart of Chornobyl", exe_name: "stalker2-win64-shipping.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("3097560"), name: "Liar's Bar", exe_name: "liar's bar.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2780980"), name: "LOCKDOWN Protocol", exe_name: "lockdownprotocol-win64-shipping.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("3419430"), name: "Bongo Cat", exe_name: "bongocat.exe", recommended_profile: "balanced-gaming", custom_cover: None },

    // --- Competitive FPS & Shooters ---
    FamousGameDef { steam_appid: Some("730"), name: "Counter-Strike 2", exe_name: "cs2.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: None, name: "VALORANT", exe_name: "valorant-win64-shipping.exe", recommended_profile: "competitive-fps", custom_cover: Some("https://cmsassets.rgpub.io/sanity/images/dsfx7636/news_live/4c621d201c906d4df93ff9f11a91bf1f4c7bc4c0-1920x1080.jpg") },
    FamousGameDef { steam_appid: Some("359550"), name: "Tom Clancy's Rainbow Six Siege", exe_name: "rainbowsix.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1172470"), name: "Apex Legends", exe_name: "r5apex.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1938090"), name: "Call of Duty", exe_name: "cod.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("2357570"), name: "Overwatch 2", exe_name: "overwatch.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("2767030"), name: "Marvel Rivals", exe_name: "marvel-win64-shipping.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("578080"), name: "PUBG: BATTLEGROUNDS", exe_name: "tslgame.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: None, name: "Fortnite", exe_name: "fortniteclient-win64-shipping.exe", recommended_profile: "competitive-fps", custom_cover: Some("https://cdn2.unrealengine.com/fortnite-chapter-5-key-art-1920x1080-5f4c17a56a29.jpg") },
    FamousGameDef { steam_appid: Some("2073850"), name: "THE FINALS", exe_name: "discovery.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("440"), name: "Team Fortress 2", exe_name: "tf_win64.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1517290"), name: "Battlefield 2042", exe_name: "bf2042.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1238840"), name: "Battlefield 1", exe_name: "bf1.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1238810"), name: "Battlefield V", exe_name: "bfv.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1085660"), name: "Destiny 2", exe_name: "destiny2.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("553850"), name: "HELLDIVERS 2", exe_name: "helldivers2.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: None, name: "Escape from Tarkov", exe_name: "escapefromtarkov.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1422450"), name: "Deadlock", exe_name: "project8.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("594650"), name: "Hunt: Showdown 1896", exe_name: "huntgame.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1240440"), name: "Halo Infinite", exe_name: "haloinfinite.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("393380"), name: "Squad", exe_name: "squadgame.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("686810"), name: "Hell Let Loose", exe_name: "hll-win64-shipping.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1144200"), name: "Ready or Not", exe_name: "readyornot-win64-shipping.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("230410"), name: "Warframe", exe_name: "warframe.x64.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("782330"), name: "DOOM Eternal", exe_name: "doometernalx64vk.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("550"), name: "Left 4 Dead 2", exe_name: "left4dead2.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("218620"), name: "PAYDAY 2", exe_name: "payday2_win32_release.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1272080"), name: "PAYDAY 3", exe_name: "payday3client-win64-shipping.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2074920"), name: "The First Descendant", exe_name: "m1-win64-shipping.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1966720"), name: "Lethal Company", exe_name: "lethal company.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("236390"), name: "War Thunder", exe_name: "aces.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1407200"), name: "World of Tanks", exe_name: "worldoftanks.exe", recommended_profile: "balanced-gaming", custom_cover: None },

    // --- MOBA, Sports & Competitive ---
    FamousGameDef { steam_appid: None, name: "League of Legends", exe_name: "league of legends.exe", recommended_profile: "competitive-fps", custom_cover: Some("https://cmsassets.rgpub.io/sanity/images/dsfx7636/news/f783b3939a0f124455d9a15a83e63c9e95a8f77e-1920x1080.jpg") },
    FamousGameDef { steam_appid: Some("570"), name: "Dota 2", exe_name: "dota2.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("252950"), name: "Rocket League", exe_name: "rocketleague.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("2669320"), name: "EA SPORTS FC 25", exe_name: "fc25.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2195250"), name: "EA SPORTS FC 24", exe_name: "fc24.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1203220"), name: "NARAKA: BLADEPOINT", exe_name: "narakabladepoint.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("381210"), name: "Dead by Daylight", exe_name: "deadbydaylight-win64-shipping.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1364780"), name: "Street Fighter 6", exe_name: "streetfighter6.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1778820"), name: "TEKKEN 8", exe_name: "polaris-win64-shipping.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("291550"), name: "Brawlhalla", exe_name: "brawlhalla.exe", recommended_profile: "competitive-fps", custom_cover: None },

    // --- Open World, Action & AAA RPG ---
    FamousGameDef { steam_appid: Some("271590"), name: "Grand Theft Auto V", exe_name: "gta5.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: None, name: "FiveM", exe_name: "fivem_gtaprocess.exe", recommended_profile: "competitive-fps", custom_cover: Some("https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/271590/header.jpg") },
    FamousGameDef { steam_appid: Some("1174180"), name: "Red Dead Redemption 2", exe_name: "rdr2.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1091500"), name: "Cyberpunk 2077", exe_name: "cyberpunk2077.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1245620"), name: "ELDEN RING", exe_name: "eldenring.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1086940"), name: "Baldur's Gate 3", exe_name: "bg3_dx11.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2358720"), name: "Black Myth: Wukong", exe_name: "b1-win64-shipping.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("292030"), name: "The Witcher 3: Wild Hunt", exe_name: "witcher3.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("489830"), name: "The Elder Scrolls V: Skyrim Special Edition", exe_name: "skyrimse.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("377160"), name: "Fallout 4", exe_name: "fallout4.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1716740"), name: "Starfield", exe_name: "starfield.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("990080"), name: "Hogwarts Legacy", exe_name: "hogwartslegacy.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1593500"), name: "God of War", exe_name: "gow.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2322010"), name: "God of War Ragnarök", exe_name: "gowr.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1817070"), name: "Marvel's Spider-Man Remastered", exe_name: "spider-man.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2215430"), name: "Ghost of Tsushima DIRECTOR'S CUT", exe_name: "ghostoftsushima.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1888930"), name: "The Last of Us Part I", exe_name: "tlou-i.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2420110"), name: "Horizon Forbidden West Complete Edition", exe_name: "horizonforbiddenwest.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("814380"), name: "Sekiro: Shadows Die Twice", exe_name: "sekiro.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("374320"), name: "DARK SOULS III", exe_name: "darksoulsiii.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2050650"), name: "Resident Evil 4", exe_name: "re4.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1771300"), name: "Kingdom Come: Deliverance II", exe_name: "kingdomcome.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2183900"), name: "Warhammer 40,000: Space Marine 2", exe_name: "warhammer 40000 space marine 2 - retail.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("582010"), name: "Monster Hunter: World", exe_name: "monsterhunterworld.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2246340"), name: "Monster Hunter Wilds", exe_name: "monsterhunterwilds.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2344520"), name: "Diablo IV", exe_name: "diablo iv.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2694490"), name: "Path of Exile 2", exe_name: "pathofexilesteam.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("238960"), name: "Path of Exile", exe_name: "pathofexilesteam.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1599340"), name: "Lost Ark", exe_name: "lostark.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("39210"), name: "FINAL FANTASY XIV Online", exe_name: "ffxiv_dx11.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: None, name: "World of Warcraft", exe_name: "wow.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: None, name: "Genshin Impact", exe_name: "genshinimpact.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: None, name: "Honkai: Star Rail", exe_name: "starrail.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1627720"), name: "Lies of P", exe_name: "lop-win64-shipping.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2208920"), name: "Assassin's Creed Valhalla", exe_name: "acvalhalla.exe", recommended_profile: "balanced-gaming", custom_cover: None },

    // --- Survival, Sandbox & Co-op ---
    FamousGameDef { steam_appid: None, name: "Minecraft", exe_name: "javaw.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: None, name: "Roblox", exe_name: "robloxplayerbeta.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("252490"), name: "Rust", exe_name: "rustclient.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("221100"), name: "DayZ", exe_name: "dayz_x64.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("1623730"), name: "Palworld", exe_name: "palworld-win64-shipping.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("892970"), name: "Valheim", exe_name: "valheim.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("346110"), name: "ARK: Survival Evolved", exe_name: "shootergame.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2399830"), name: "ARK: Survival Ascended", exe_name: "arkascended.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1326470"), name: "Sons Of The Forest", exe_name: "sonsoftheforest.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("108600"), name: "Project Zomboid", exe_name: "projectzomboid64.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("251570"), name: "7 Days to Die", exe_name: "7daystodie.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("275850"), name: "No Man's Sky", exe_name: "nms.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1172620"), name: "Sea of Thieves", exe_name: "sotgame.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("548430"), name: "Deep Rock Galactic", exe_name: "fsd-win64-shipping.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("739630"), name: "Phasmophobia", exe_name: "phasmophobia.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("4000"), name: "Garry's Mod", exe_name: "gmod.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("945360"), name: "Among Us", exe_name: "among us.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1203620"), name: "Enshrouded", exe_name: "enshrouded.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1604030"), name: "V Rising", exe_name: "vrising.exe", recommended_profile: "balanced-gaming", custom_cover: None },

    // --- Racing, Sim, Strategy & Indie Classics ---
    FamousGameDef { steam_appid: Some("1551360"), name: "Forza Horizon 5", exe_name: "forzahorizon5.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("244210"), name: "Assetto Corsa", exe_name: "acs.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("805550"), name: "Assetto Corsa Competizione", exe_name: "ac2-win64-shipping.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("227300"), name: "Euro Truck Simulator 2", exe_name: "eurotrucks2.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("284160"), name: "BeamNG.drive", exe_name: "beamng.drive.x64.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1250410"), name: "Microsoft Flight Simulator", exe_name: "flightsimulator.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2488620"), name: "F1 24", exe_name: "f1_24.exe", recommended_profile: "competitive-fps", custom_cover: None },
    FamousGameDef { steam_appid: Some("413150"), name: "Stardew Valley", exe_name: "stardew valley.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("105600"), name: "Terraria", exe_name: "terraria.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("427520"), name: "Factorio", exe_name: "factorio.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("526870"), name: "Satisfactory", exe_name: "factorygame-win64-shipping.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("294100"), name: "RimWorld", exe_name: "rimworldwin64.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("289070"), name: "Sid Meier's Civilization VI", exe_name: "civilizationvi_dx12.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1145360"), name: "Hades", exe_name: "hades.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1145350"), name: "Hades II", exe_name: "hades2.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("367520"), name: "Hollow Knight", exe_name: "hollow_knight.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("2379780"), name: "Balatro", exe_name: "balatro.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("1222670"), name: "The Sims 4", exe_name: "ts4_x64.exe", recommended_profile: "balanced-gaming", custom_cover: None },
    FamousGameDef { steam_appid: Some("322170"), name: "Geometry Dash", exe_name: "geometrydash.exe", recommended_profile: "competitive-fps", custom_cover: None },
];

pub fn lookup_by_steam_appid(appid: &str) -> Option<&'static FamousGameDef> {
    FAMOUS_GAMES
        .iter()
        .find(|g| g.steam_appid == Some(appid))
}

pub fn lookup_by_name_or_exe(name: &str, exe: &str) -> Option<&'static FamousGameDef> {
    let norm_name = name.trim().to_ascii_lowercase();
    let norm_exe = exe.trim().to_ascii_lowercase();

    FAMOUS_GAMES.iter().find(|g| {
        (!norm_exe.is_empty() && g.exe_name.eq_ignore_ascii_case(&norm_exe))
            || (!norm_name.is_empty() && g.name.to_ascii_lowercase() == norm_name)
            || (!norm_name.is_empty()
                && norm_name.len() >= 5
                && (g.name.to_ascii_lowercase().contains(&norm_name)
                    || norm_name.contains(&g.name.to_ascii_lowercase())))
    })
}

pub fn catalog_items() -> Vec<FamousGameCatalogItem> {
    FAMOUS_GAMES
        .iter()
        .map(|g| FamousGameCatalogItem {
            name: g.name.to_string(),
            exe_name: g.exe_name.to_string(),
            cover_url: g.cover_url(),
            recommended_profile: g.recommended_profile.to_string(),
        })
        .collect()
}
