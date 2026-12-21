# Nithin Voice

A small voice agent platform that runs on your own computer. Create an agent, talk to it in the browser, and save interested callers as leads.

## Start it

You need Node.js 18 or newer. Get the LTS version from https://nodejs.org

1. Open this folder in VS Code.
2. Open Terminal > New Terminal.
3. Type `node server.js` and press Enter. On Windows you can also double-click `start.bat`.
4. Open http://localhost:3000 in Microsoft Edge or Google Chrome. The Nithin Business portfolio is at http://localhost:3000/portfolio.html.
5. Open Settings, paste a free key from https://aistudio.google.com/apikey, and choose Test and save.
6. Open Agent Studio, edit an agent, and use the test call panel to start a call. Allow the microphone.

There is nothing to install with npm.

## How a call works

1. **Listen:** the browser turns your voice into text (STT).
2. **Think:** the server sends the conversation to the AI model (LLM), with the agent's instructions and the caller's record.
3. **Speak:** the browser reads the reply aloud (TTS).

When the call ends, the AI reads the transcript and fills in the summary and details.

## The three cases

| Case | What happens |
| --- | --- |
| E1 known customer | The number is in Customers, so the agent gets the caller's name and record |
| E2 unknown customer | The agent asks for a name and what they need |
| E3 lead | A new caller is interested and agrees to a call back, so they are saved in Leads |

## Files

| File | Job |
| --- | --- |
| `server.js` | Web server and all the routes |
| `lib/agent.js` | Builds the instructions, gets replies, reads finished calls |
| `lib/llm.js` | Talks to Google Gemini or Groq |
| `lib/customers.js` | Reads the customer CSV file |
| `lib/xlsx.js` | Makes the Excel downloads |
| `lib/store.js` | Saves data as files |
| `lib/samples.js` | The first agent and five invented customers |
| `public/voice.js` | Listening and speaking in the browser |
| `public/app.js` | The screens |
| `public/portfolio.html` | Nithin Business product portfolio page |
| `public/portfolio.css` | Portfolio page styles |
| `test/app.test.js` | Automatic tests. Run `npm test` |

Your key and data are in the `data` folder, which is created the first time you start. Never share or upload that folder. Delete it to start again.

## What it does not do yet

- Real phone calls. Calls happen in the browser. A phone number needs a telephone provider and a public server.
- Logins. Only the computer it runs on can open it.
- HRMS, Confluence and Notion. Company information goes in the agent's instructions for now.
