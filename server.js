const express = require("express");
const crypto = require("crypto");

const app = express();
app.use(express.json({ limit: "1mb" }));

const PORT = process.env.PORT || 10000;

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL =
    process.env.GEMINI_MODEL || "gemini-flash-latest";

const ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY;
const ELEVENLABS_VOICE_ID = process.env.ELEVENLABS_VOICE_ID;

const JARVIS_APP_TOKEN = process.env.JARVIS_APP_TOKEN;

// Authenticate requests from the Android app.
function authenticate(req, res, next) {
    const header = req.headers.authorization || "";
    const supplied = header.startsWith("Bearer ")
        ? header.substring(7)
        : "";

    if (!JARVIS_APP_TOKEN || !supplied) {
        return res.status(401).json({ error: "Unauthorized" });
    }

    const a = Buffer.from(supplied);
    const b = Buffer.from(JARVIS_APP_TOKEN);

    if (a.length !== b.length ||
        !crypto.timingSafeEqual(a, b)) {
        return res.status(401).json({ error: "Unauthorized" });
    }

    next();
}

// Backend health check.
app.get("/health", (req, res) => {
    res.json({
        status: "online",
        service: "JARVIS Backend"
    });
});

// Gemini AI chat.
app.post("/chat", authenticate, async (req, res) => {
    try {
        if (!GEMINI_API_KEY) {
            return res.status(503).json({
                error: "Gemini API key is not configured"
            });
        }

        const system = String(req.body.system || "");
        const messages = req.body.messages;

        if (!Array.isArray(messages) || messages.length === 0) {
            return res.status(400).json({
                error: "Messages are required"
            });
        }

        const contents = messages.slice(-40).map(message => ({
            role: message.role === "model" ||
                  message.role === "assistant"
                ? "model"
                : "user",
            parts: [{
                text: String(message.text || "")
            }]
        }));

        const payload = {
            contents,
            generationConfig: {
                temperature: 0.7,
                maxOutputTokens: 700
            }
        };

        if (system.trim()) {
            payload.systemInstruction = {
                parts: [{ text: system }]
            };
        }

        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": GEMINI_API_KEY
                },
                body: JSON.stringify(payload)
            }
        );

        const data = await response.json();

        if (!response.ok) {
            console.error("Gemini error:", data);
            return res.status(502).json({
                error: "Gemini could not process the request"
            });
        }

        const reply = (data.candidates?.[0]?.content?.parts || [])
            .map(part => part.text || "")
            .join("")
            .trim();

        if (!reply) {
            return res.status(502).json({
                error: "Gemini returned an empty response"
            });
        }

        return res.json({ reply });

    } catch (error) {
        console.error("Chat error:", error.message);
        return res.status(500).json({
            error: "JARVIS chat service failed"
        });
    }
});

// ElevenLabs text-to-speech.
app.post("/tts", authenticate, async (req, res) => {
    try {
        if (!ELEVENLABS_API_KEY || !ELEVENLABS_VOICE_ID) {
            return res.status(503).json({
                error: "ElevenLabs settings are not configured"
            });
        }

        const text = String(req.body.text || "").trim();

        if (!text || text.length > 5000) {
            return res.status(400).json({
                error: "Text is required and must be under 5000 characters"
            });
        }

        const response = await fetch(
            `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(ELEVENLABS_VOICE_ID)}`,
            {
                method: "POST",
                headers: {
                    "xi-api-key": ELEVENLABS_API_KEY,
                    "Content-Type": "application/json",
                    "Accept": "audio/mpeg"
                },
                body: JSON.stringify({
                    text,
                    model_id: "eleven_multilingual_v2"
                })
            }
        );

        if (!response.ok) {
            const errorText = await response.text();
            console.error("ElevenLabs error:", errorText);
            return res.status(502).json({
                error: "ElevenLabs could not generate audio"
            });
        }

        const audio = Buffer.from(
            await response.arrayBuffer()
        );

        res.setHeader("Content-Type", "audio/mpeg");
        res.setHeader("Content-Length", audio.length);
        res.setHeader("Cache-Control", "no-store");

        return res.send(audio);

    } catch (error) {
        console.error("Voice error:", error.message);
        return res.status(500).json({
            error: "JARVIS voice service failed"
        });
    }
});

app.listen(PORT, "0.0.0.0", () => {
    console.log(`JARVIS backend running on port ${PORT}`);
});
