// Talks to the AI model. Works with any service that offers the
// "chat completions" format, such as Google Gemini or Groq.

export const PROVIDERS = {
  gemini: {
    label: 'Google Gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    model: 'gemini-3.8-flash'
  },
  groq: {
    label: 'Groq',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    model: 'openai/gpt-oss-120b'
  }
};

export class LlmError extends Error {}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function chat(settings, messages, maxTokens = 1000) {
  if (!settings.key) throw new LlmError('Add your AI key in Settings first.');
  const url = settings.url || PROVIDERS[settings.provider].url;
  const body = JSON.stringify({
    model: settings.model,
    messages,
    max_tokens: maxTokens,
    reasoning_effort: 'low'
  });

  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.key}` },
        body,
        signal: AbortSignal.timeout(30000)
      });
    } catch (error) {
      throw new LlmError(error.name === 'TimeoutError'
        ? 'The AI took too long to answer. Try again.'
        : 'Could not reach the AI service. Check your internet connection.');
    }
    if (response.ok) {
      const data = await response.json();
      const text = (data.choices?.[0]?.message?.content ?? '').trim();
      if (text) return text;
      throw new LlmError('The AI sent an empty answer. Try again.');
    }
    if (response.status >= 500 && attempt === 1) {
      await wait(800);
      continue;
    }
    throw new LlmError(await explain(response, settings));
  }
}

async function explain(response, settings) {
  const detail = await response.text().catch(() => '');
  console.error(`AI service answered ${response.status}: ${detail.slice(0, 500)}`);
  if (response.status === 401 || response.status === 403 || /api.?key/i.test(detail)) {
    return 'The AI key was not accepted. Check it in Settings.';
  }
  if (response.status === 404) return `The model "${settings.model}" was not found. Check the model name in Settings.`;
  if (response.status === 429) return 'The free AI limit is used up for now. Wait a minute, or switch provider in Settings.';
  if (response.status >= 500) return 'The AI service is busy. Try again in a moment.';
  return `The AI service refused the request (${response.status}). The terminal window shows the details.`;
}
