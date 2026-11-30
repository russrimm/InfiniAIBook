// A stand-in OpenAI-compatible vision model for the end-to-end tests, so the
// real /api/screen-help route runs without a provider or any cost.
import http from "node:http";

const PORT = Number(process.env.MOCK_LLM_PORT || 3124);
let last = null;
/** How many times each chat question was answered, so repeats differ. */
const chatRuns = new Map();
/** Image prompts containing this text lose their connection; null lets them through. */
let dropPrompt = null;
/** When true the visuals planner also asks for four illustrations. */
let pictureCues = false;
/** Image generation answers only when a test turns it on; other specs rely on it failing. */
let imagesEnabled = false;
const imageCalls = [];
const TINY_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

const DIMS = 64;
const embedText = (text) => {
  const v = new Array(DIMS).fill(0);
  for (const w of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    let h = 0;
    for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    v[h % DIMS] += 1;
  }
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
};

http
  .createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true });
    if (req.method === "GET" && req.url === "/last") return send(res, 200, last ?? {});
    // Model discovery, as an OpenAI-compatible server answers it.
    if (req.method === "GET" && req.url === "/v1/models") {
      return send(res, 200, {
        object: "list",
        data: ["mock-chat", "mock-vision", "text-embedding-3-small"].map((id) => ({ id, object: "model" })),
      });
    }
    // Test control: which image prompts lose their connection, and what was asked for.
    if (req.url === "/faults") {
      if (req.method === "GET") return send(res, 200, { dropPrompt, imageCalls });
      let raw = "";
      req.on("data", (c) => (raw += c));
      return req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        dropPrompt = typeof body.dropPrompt === "string" ? body.dropPrompt : null;
        if (typeof body.pictureCues === "boolean") pictureCues = body.pictureCues;
        if (typeof body.images === "boolean") imagesEnabled = body.images;
        if (body.reset) imageCalls.length = 0;
        send(res, 200, { dropPrompt, pictureCues, imagesEnabled, imageCalls });
      });
    }
    const isEmbeddings = req.url?.endsWith("/embeddings");
    const isImages = req.url?.endsWith("/images/generations") && imagesEnabled;
    if (req.method !== "POST" || !(isEmbeddings || isImages || req.url?.endsWith("/chat/completions"))) {
      return send(res, 404, { error: { message: "not found" } });
    }
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw);

      // Image generation: a one-pixel PNG, or a connection reset like the one
      // Azure sometimes sends, for prompts a test has marked.
      if (isImages) {
        const prompt = String(body.prompt ?? "");
        imageCalls.push(prompt);
        if (dropPrompt && prompt.includes(dropPrompt)) return req.socket.resetAndDestroy();
        return send(res, 200, { created: 1, data: [{ b64_json: TINY_PNG }] });
      }

      // Embeddings: a deterministic hashed bag-of-words vector per input.
      if (isEmbeddings) {
        const inputs = Array.isArray(body.input) ? body.input : [body.input];
        return send(res, 200, {
          object: "list",
          model: body.model,
          data: inputs.map((t, index) => ({ object: "embedding", index, embedding: embedText(String(t)) })),
          usage: { prompt_tokens: 1, total_tokens: 1 },
        });
      }

      const user = body.messages.at(-1);
      const parts = Array.isArray(user.content) ? user.content : [{ type: "text", text: user.content }];
      const text = parts.filter((p) => p.type === "text").map((p) => p.text).join("\n");
      const image = parts.find((p) => p.type === "image_url");

      // The vision probe: bill like a model that saw the image.
      if (text === "Reply OK.") {
        return send(res, 200, {
          choices: [{ message: { role: "assistant", content: "OK" } }],
          usage: { prompt_tokens: image ? 100 : 8 },
        });
      }

      const system = body.messages[0]?.role === "system" ? String(body.messages[0].content) : "";
      const reply = (obj) =>
        send(res, 200, {
          choices: [{ message: { role: "assistant", content: JSON.stringify(obj) } }],
          usage: { prompt_tokens: 900 },
        });

      // Infographic style suggestions.
      if (system.startsWith("You choose infographic formats")) {
        last = { kind: "suggest", system: system.slice(0, 60) };
        return reply({
          suggestions: [
            { style: "timeline", reason: "The sources follow the pilot month by month" },
            { style: "funnel", reason: "Survey to weekly volunteers narrows step by step" },
            { style: "not-a-style", reason: "ignored" },
            { style: "myths", reason: "The notes correct common worries" },
          ],
        });
      }

      // An infographic brief, carrying every layout's fields so any style renders.
      if (system.includes("Design a visual infographic")) {
        last = { kind: "infographic", system };
        return reply({
          title: "Garden pilot at a glance [1]",
          subtitle: "What the mock sources say",
          stats: [{ value: "24", label: "Beds", caption: "Built in spring [1]" }],
          sections: [{ heading: "Plan", icon: "🌱", bullets: ["Build 24 beds [1]"] }],
          takeaway: "Steady volunteers matter most [1].",
          milestones: [
            { date: "Mar", title: "Workshops", detail: "Volunteers join [1]." },
            { date: "Apr", title: "Build day", detail: "Beds go up [1]." },
            { date: "Sep", title: "Harvest", detail: "Review the season [1]." },
          ],
          levels: [
            { label: "Surveyed", detail: "Everyone asked [1].", value: "210" },
            { label: "Weekly", detail: "Committed helpers [1].", value: "12" },
          ],
          myths: [{ myth: "Nobody wants it", fact: "Most residents do [1]." }],
          pros: ["Saves water [1]"],
          cons: ["Costs money [1]"],
          terms: [{ term: "Drip line", definition: "Slow watering tube [1]." }],
          flow: ["Plant", "Water", "Harvest"],
        });
      }

      // A training transcript.
      if (system.includes("experienced corporate trainer")) {
        last = { kind: "training", system: system.slice(0, 60) };
        return reply({
          title: "Running a garden pilot",
          description: "Plan and staff a community garden pilot.",
          objectives: ["Explain why volunteers matter", "Plan the build budget"],
          sections: [
            {
              title: "Welcome",
              text:
                "Welcome to this session on garden pilots. Today you will learn two things. " +
                "First, why steady volunteers matter. Second, how to plan the build budget.",
            },
            {
              title: "The numbers",
              text:
                "The pilot built 24 raised beds in April. A drip kit costs about 640 dollars. " +
                "It uses about 40 percent less water than hand watering. Take a moment to remember that number.",
            },
          ],
        });
      }

      // Visuals for a training transcript; one anchor is deliberately not in the script.
      if (system.includes("senior instructional designer and video editor")) {
        last = { kind: "training-visuals", system: system.slice(0, 60) };
        const pictures = pictureCues
          ? [
              ["First, why steady volunteers matter", "Volunteers planting seedlings together", "Volunteers"],
              ["Second, how to plan the build budget", "A drip irrigation kit on a workbench", "Drip kit"],
            ]
          : [];
        const pictures2 = pictureCues
          ? [
              ["The pilot built 24 raised beds", "UNLUCKY raised beds in early spring", "Raised beds"],
              ["Take a moment to remember that number", "A basket of fresh vegetables", "Harvest"],
            ]
          : [];
        const imageCue = ([anchor, imagePrompt, caption]) => ({
          kind: "image", anchor, layout: "side-right", imagePrompt, caption,
        });
        // A video clip only when the planner was asked to propose them.
        const clipCues = system.includes('"clip" — a short cinematic')
          ? [
              {
                kind: "clip",
                anchor: "Second, how to plan the build budget",
                layout: "side-right",
                clipPrompt: "A slow dolly shot along a row of raised garden beds at dawn, single continuous shot, no text.",
                caption: "Beds at dawn",
              },
            ]
          : [];
        return reply({
          sections: [
            {
              section: 1,
              cues: [
                { kind: "title", anchor: "Welcome to this session", layout: "side-left", title: "Garden pilots" },
                {
                  kind: "objectives",
                  anchor: "Today you will learn two things",
                  layout: "side-right",
                  bullets: [
                    { text: "Steady volunteers", anchor: "First, why steady volunteers matter" },
                    { text: "Build budget", anchor: "Second, how to plan the build budget" },
                  ],
                },
                ...pictures.map(imageCue),
                ...clipCues,
              ],
            },
            {
              section: 2,
              cues: [
                {
                  kind: "stat",
                  anchor: "It uses about 40 percent less water",
                  layout: "pip",
                  stat: { value: "40%", label: "less water than hand watering" },
                },
                { kind: "quote", anchor: "words the presenter never says", quote: { text: "Dropped" } },
                ...pictures2.map(imageCue),
              ],
            },
          ],
        });
      }

      // Intro and outro prompt drafting for training videos and motion explainers.
      if (system.includes("cinematographer writing a prompt")) {
        last = { kind: "bookend-prompt", system: system.slice(0, 60) };
        return reply({
          prompt: system.includes("(opening)")
            ? "A slow push-in over a sunlit community garden at dawn, mist over fresh soil, a single continuous shot with no text on screen."
            : "A gentle pull-back from a finished raised bed at golden hour, a single continuous shot with no text on screen.",
        });
      }

      // A motion explainer script.
      if (system.includes("scriptwriter and art director for 2D motion-graphics")) {
        last = { kind: "motion-plan", system: system.slice(0, 60) };
        const scene = (beat, headline, narration, transition) => ({
          beat,
          headline,
          subline: "The pilot builds 24 raised beds.",
          callouts: [],
          background: beat === "cta" ? "" : "A bright community garden with raised wooden beds in the morning",
          actors: [{ kind: "prop", description: "a raised garden bed with seedlings", placement: "center", entrance: "pop", idle: "float" }],
          narration,
          transition,
        });
        return reply({
          title: "Riverside garden pilot",
          description: "How a garden pilot gets built.",
          style: {
            palette: { dark: "#1B2A41", primary: "#2E7D32", accent: "#F9A825", pop: "#E64A19", light: "#F5F7F2" },
            hero: "a gardener in a green apron and a yellow hat",
          },
          scenes: [
            scene("problem", "NO FRESH FOOD", "Many neighbors live far from fresh vegetables. A garden can change that.", "wipe"),
            scene("how", "24 RAISED BEDS", "The pilot builds twenty four raised beds in April, with a drip kit for each.", "slide"),
            scene("cta", "JOIN THE PILOT", "Sign up to volunteer for the next build day.", "fade"),
          ],
        });
      }

      // Clip prompt drafting for the Studio "Video clip" generator.
      if (system.includes("cinematographer writing prompts")) {
        last = { kind: "clip-prompts", system: system.slice(0, 60) };
        return reply({
          prompts: [
            {
              title: "Raised beds at dawn",
              prompt:
                "A slow dolly shot along twenty-four raised garden beds at dawn, warm light on fresh soil, a single continuous shot with no text on screen.",
            },
          ],
        });
      }

      // Follow-up question suggestions for a chat answer.
      if (system.includes("You suggest follow-up questions")) {
        last = { kind: "chat-suggest", system: system.slice(0, 60) };
        return reply({
          suggestions: ["What does a drip kit cost?", "When do the workshops start?", "Who builds the beds?"],
        });
      }

      // A grounded chat answer, streamed like the real API. Each repeat of a
      // question gets a new number, so a regenerated answer is visibly different.
      if (system.includes("You are InfiniAIBook, a research assistant") && body.stream) {
        const question = String(user.content);
        const n = (chatRuns.get(question) ?? 0) + 1;
        chatRuns.set(question, n);
        last = { kind: "chat", system: system.slice(0, 60), temperature: body.temperature ?? null };
        const answer = `Answer ${n} to "${question}": the pilot builds 24 raised beds [1].`;
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        const chunk = (content) =>
          res.write(`data: ${JSON.stringify({ id: "mock", object: "chat.completion.chunk", choices: [{ index: 0, delta: { content } }] })}\n\n`);
        for (const word of answer.split(/(?<= )/)) chunk(word);
        res.write("data: [DONE]\n\n");
        return res.end();
      }

      last = {
        model: body.model,
        jsonMode: body.response_format?.type === "json_object",
        system: body.messages[0]?.role === "system" ? body.messages[0].content.slice(0, 60) : null,
        roles: body.messages.map((m) => m.role),
        hasImage: Boolean(image?.image_url?.url?.startsWith("data:image/jpeg;base64,")),
        detail: image?.image_url?.detail ?? null,
        prompt: text,
      };
      const vision = {
        status: "next_step",
        say: "I can see an editor. The **Share** button is at the top right.",
        step: "Click Share at the top right.",
        target: { x: 1100, y: 12, w: 160, h: 40, label: "Share" },
      };
      return send(res, 200, {
        choices: [{ message: { role: "assistant", content: "```json\n" + JSON.stringify(vision) + "\n```" } }],
        usage: { prompt_tokens: 1500 },
      });
    });
  })
  .listen(PORT, "127.0.0.1", () => console.log(`mock LLM on http://127.0.0.1:${PORT}`));
