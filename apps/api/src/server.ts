import { createApp } from "./app.js";
import { config } from "./config.js";
import { assertAuthConfig, startSimulator } from "@twiggy/core";

assertAuthConfig();
createApp().listen(config.port, () => console.log(`Twiggy API listening on :${config.port}`));
startSimulator(); // advances order states in the background (SIM_STEP_SECONDS, default 20s)
