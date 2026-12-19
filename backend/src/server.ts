import app from "./app/app.js";
import { env } from "./config/env.js";
import {
  checkDatabaseConnection,
  closeDatabaseConnection,
} from "./db/index.js";

async function startServer(): Promise<void> {
  try {
    // Verify PostgreSQL connection before starting the API
    await checkDatabaseConnection();

    const server = app.listen(env.PORT, () => {
      console.log("-----------------------------------");
      console.log(`🚀 ${env.APP_NAME ?? "FinPilot"} API started`);
      console.log(`🌐 URL: http://localhost:${env.PORT}`);
      console.log(`🏥 Health: http://localhost:${env.PORT}/health`);
      console.log(`⚙️ Environment: ${env.NODE_ENV}`);
      console.log("-----------------------------------");
    });

    const shutdown = (signal: string): void => {
      console.log(`\n${signal} received. Shutting down...`);

      server.close(async () => {
        try {
          await closeDatabaseConnection();
          console.log("✅ Database connections closed");
          process.exit(0);
        } catch (error) {
          console.error("❌ Shutdown error:", error);
          process.exit(1);
        }
      });
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
  } catch (error) {
    console.error("❌ Failed to start FinPilot API:", error);
    await closeDatabaseConnection();
    process.exit(1);
  }
}

void startServer();
