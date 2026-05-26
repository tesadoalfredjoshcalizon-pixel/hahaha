import express from "express";
import path from "path";

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Error handling for the server
  process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  });

  process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err);
  });

  // API routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // WiFi Telemetry Endpoint
  app.use(express.json());
  app.post("/api/telemetry", async (req, res) => {
    try {
      const { workerId, hr, temp, spo2 } = req.body;
      if (!workerId) return res.status(400).json({ error: "workerId required" });

      // Clean numbers
      const heartRate = Number(hr) || 0;
      const bodyTemp = Number(temp) || 0;
      const oxygenLevel = Number(spo2) || 0;

      // Update Firestore
      const { db } = await import("./src/lib/firebase");
      const { doc, updateDoc } = await import("firebase/firestore");
      
      const workerRef = doc(db, "workers", workerId);
      await updateDoc(workerRef, {
        vitals: {
          heartRate,
          bodyTemp,
          oxygenLevel,
          lastSync: new Date().toISOString()
        },
        // Simple status auto-triaging
        status: heartRate > 110 || bodyTemp > 38 || (oxygenLevel > 0 && oxygenLevel < 92) ? 'Warning' : 'Active'
      });

      res.json({ status: "success", received: { heartRate, bodyTemp, oxygenLevel } });
    } catch (error) {
      console.error("Telemetry Processing Error:", error);
      res.status(500).json({ error: "Server sync failed" });
    }
  });

  const mode = process.env.NODE_ENV || "development";
  console.log(`Starting server in ${mode} mode...`);

  // Vite middleware for development
  if (mode !== "production") {
    try {
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: "spa",
      });
      app.use(vite.middlewares);
    } catch (e) {
      console.error("Failed to load Vite middleware:", e);
    }
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    console.log(`Serving static files from: ${distPath}`);
    app.use(express.static(distPath));
    // Support all routes for SPA
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer().catch(err => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
