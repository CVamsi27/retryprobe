// Optional OpenAI Node example. Replace the completion call with your wrapper.
import OpenAI from 'openai';

export async function checkCompletion(nextStatus, outerAttempts = 1) {
  const client = new OpenAI({
    apiKey: 'offline',
    baseURL: 'https://example.invalid/v1',
    maxRetries: 2,
    fetch: async () => {
      const status = nextStatus();
      const body = status === 200 ? {
        id: 'test', model: 'mock', object: 'chat.completion', created: 1,
        choices: [{index: 0, finish_reason: 'stop', message: {role: 'assistant', content: 'OK'}}],
      } : {error: {message: 'synthetic'}};
      return new Response(JSON.stringify(body), {
        status, headers: {'content-type': 'application/json', 'retry-after-ms': '1'},
      });
    },
  });
  for (let n = 1; n <= outerAttempts; n++) {
    try {
      const result = await client.chat.completions.create({
        model: 'mock', messages: [{role: 'user', content: 'test'}],
      });
      return result.choices[0].message.content === 'OK';
    } catch (error) {
      if (!(error instanceof OpenAI.APIError) || !error.status) throw error;
      if (![429, 503].includes(error.status) || n === outerAttempts) return false;
    }
  }
}
