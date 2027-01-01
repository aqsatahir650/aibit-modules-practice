import dotenv from "dotenv";

// Process env wins. `.env.local` overrides `.env` for local packaging without editing committed defaults.
dotenv.config({ path: ".env.local" });
dotenv.config();
