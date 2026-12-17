// This file runs on Vercel's server, not in the browser.
// It keeps your Gemini API key secret.

const ROLES = ["Python Developer", "Java Developer", "Data Analyst", "Web Developer"];
const LEVELS = ["Beginner", "Intermediate", "Advanced"];
const TYPES = ["Technical", "HR", "Aptitude", "Behavioural", "Mixed"];

// How each question type is described to Gemini
const TYPE_WORDS = {
  "Technical": "technical",
  "HR": "HR",
  "Aptitude": "aptitude (quantitative, logical reasoning and verbal ability)",
  "Behavioural": "behavioural (\"Tell me about a time when...\")",
  "Mixed": "mixed (technical, HR, aptitude and behavioural)"
};
// Free models to try, in order. If one is busy, the next one is used.
const MODELS = ["gemini-flash-latest", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];

// Wait for a short time (in milliseconds)
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default {
  async fetch(request) {
    // 1. Only accept POST requests from our web page
    if (request.method !== "POST") {
      return Response.json({ error: "Please use the Generate button." }, { status: 405 });
    }

    // 2. Read the student's choices and check they are allowed values
    const body = await request.json().catch(() => ({}));
    const role = body.role;
    const level = body.level;
    const type = body.type;
    const count = Number(body.count);

    if (!ROLES.includes(role) || !LEVELS.includes(level) || !TYPES.includes(type) ||
        !(count >= 1 && count <= 10)) {
      return Response.json({ error: "Please choose a valid option from each list." }, { status: 400 });
    }

    // 3. Get the secret key from Vercel Environment Variables
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return Response.json({ error: "API key missing. Add GEMINI_API_KEY in Vercel settings and redeploy." }, { status: 500 });
    }

    // 4. Write the instruction (prompt) for Gemini
    const kind = TYPE_WORDS[type];
    const prompt =
      "You are an interview preparation assistant for college students. " +
      "Generate " + count + " " + level.toLowerCase() + "-level " + kind +
      " interview questions for a " + role + ". " +
      "For each question, provide a clear sample answer and a short explanation of why it is asked. " +
      "For aptitude questions, give the correct answer with short working steps. " +
      "For behavioural questions, write the sample answer using the STAR method (Situation, Task, Action, Result). " +
      "Keep the language simple. Do not claim that these are actual questions from a particular company. " +
      'Reply only with JSON in this shape: {"questions":[{"question":"...","answer":"...","explanation":"..."}]}';

    // 5. Call Gemini. If it is busy (error 503), wait and try the next free model.
    let geminiReply;
    for (let i = 0; i < MODELS.length; i++) {
      const url = "https://generativelanguage.googleapis.com/v1beta/models/" + MODELS[i] + ":generateContent";
      geminiReply = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" }
        })
      });
      if (geminiReply.ok) break;

      console.log("Gemini error:", MODELS[i], geminiReply.status, await geminiReply.text());
      // 400 or 403 means the key is wrong, so trying again will not help
      if (geminiReply.status === 400 || geminiReply.status === 403) break;
      await wait(1000);
    }

    if (!geminiReply.ok) {
      let message = "Gemini could not answer (error " + geminiReply.status + "). Check the Vercel logs.";
      if (geminiReply.status === 429) message = "Free limit reached for now. Please wait a minute and try again.";
      if (geminiReply.status === 503) message = "Gemini is very busy right now. Please wait a minute and try again.";
      return Response.json({ error: message }, { status: 502 });
    }

    // 6. Take out the questions and send them back to the web page
    try {
      const data = await geminiReply.json();
      const text = data.candidates[0].content.parts[0].text;
      const result = JSON.parse(text);
      return Response.json({ questions: result.questions });
    } catch (e) {
      return Response.json({ error: "Gemini gave an unexpected answer. Please try again." }, { status: 502 });
    }
  }
};
