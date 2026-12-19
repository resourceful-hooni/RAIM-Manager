import express from "express";
import path from "path";

// 대시보드 AI 인사이트는 브라우저에서 Firebase AI Logic(App Check 보호)으로 부른다 (src/lib/aiInsights.ts).
// 예전 /api/analyze(서버에서 Gemini 키로 호출)는 배포 사이트에서 쓰이지 않고 단종 모델을 불러 없앴다.

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Route to safely serve Excel Template without PWA / service worker UTF-8 corruption
  app.get("/api/download-template", (req, res) => {
    const fs = require("fs");
    const path = require("path");
    
    // Check main workspace sheets dir first, then fall back to public sheets
    let templatePath = path.join(process.cwd(), "sheets", "양식.xlsx");
    if (!fs.existsSync(templatePath)) {
      templatePath = path.join(process.cwd(), "public", "sheets", "양식.xlsx");
    }

    if (!fs.existsSync(templatePath)) {
      console.error("[Template Server] Excel template not found at:", templatePath);
      return res.status(404).json({ 
        error: "서버 디스크에서 엑셀 양식 파일을 찾을 수 없습니다.",
        searchedPath: templatePath
      });
    }

    try {
      const fileStats = fs.statSync(templatePath);
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Length", fileStats.size);
      res.setHeader("Content-Disposition", "attachment; filename=template.xlsx");
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
      res.setHeader("Pragma", "no-cache");

      const fileStream = fs.createReadStream(templatePath);
      fileStream.on("error", (streamErr: any) => {
        console.error("[Template Server] Stream error:", streamErr);
        if (!res.headersSent) {
          res.status(500).json({ error: "파일 스트리밍 중 서버 오류가 발생했습니다.", details: streamErr.message });
        }
      });
      fileStream.pipe(res);
    } catch (err: any) {
      console.error("[Template Server] Failed to serve excel template:", err);
      if (!res.headersSent) {
        res.status(500).json({ error: "엑셀 템플릿 로딩 중 오류가 발생했습니다.", details: err.message });
      }
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
