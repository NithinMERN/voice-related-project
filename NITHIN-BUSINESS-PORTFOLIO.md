# Nithin Business
## Voice AI and customer conversation tools

### About

Nithin Business is developing practical digital tools for businesses that want to make customer conversations easier to manage. Its current product, **Nithin Voice**, is a local browser-based prototype for configuring voice assistants, trying customer conversations, and organizing follow-up leads.

### Product: Nithin Voice

Nithin Voice brings an experimental voice-assistant workflow into one simple workspace. A business can create an agent, set its language and instructions, test a conversation in a supported browser, and review the saved call record.

### Current capabilities

- **Agent setup:** configure an agent’s name, business, language, voice, welcome message, instructions, and call details to capture.
- **Browser-based conversations:** use browser speech recognition and speech playback, or type when microphone input is unavailable.
- **AI responses:** connect the app to Google Gemini or Groq using a compatible chat API.
- **Customer context:** import a CSV customer list so a matching caller can be recognized during a test call.
- **Call follow-up:** review call records and summaries, capture interested callers as leads, and update lead status.
- **Workspace overview:** see call and lead counts, recent calls, lead stages, and activity over the last seven days.
- **Exports:** download call and lead records as Excel workbooks.

### How the current prototype works

1. The browser listens to speech and turns it into text.
2. The local Node.js server combines the conversation with the agent’s instructions and any matching customer record.
3. The selected AI provider generates a reply.
4. The browser reads the reply aloud.
5. After the call, the app requests a summary and lead details, then saves the result locally.

### Current architecture

**Browser voice interface → Node.js application server → Google Gemini or Groq → local call and lead records**

The browser provides speech recognition and speech synthesis. The server handles agent configuration, AI requests, customer matching, call records, and exports. The application stores its data on the computer running the demo.

### Current status and limitations

Nithin Voice is a local prototype, not a hosted or production contact-centre service.

- Conversations take place in the browser; real inbound and outbound telephone calls are not connected.
- The app is designed for use on the computer running the server; team accounts and logins are not implemented.
- Speech recognition and available voices depend on the browser and operating system.
- Conversation text is sent to the configured AI provider to generate responses and summaries. Review that provider’s data policies and use invented details while evaluating the prototype.

### Roadmap

Future work may include:

- Connecting a telephone provider for real calls.
- Adding secure team accounts and hosted deployment.
- Supporting additional speech recognition, language model, and speech synthesis providers.
- Adding operational monitoring, stronger access controls, and production data-retention options.

These are roadmap ideas, not features currently available in the prototype.

### Portfolio introduction

> Nithin Business is developing Nithin Voice, a browser-based voice AI prototype for small-business customer conversations. The current demo lets teams configure an assistant, test a spoken conversation, recognize callers from an imported customer list, and organize call summaries and follow-up leads. It is an early local prototype, with real phone calling and hosted team access planned as future work.

### Contact

Add your preferred business email, phone number, or website here before sharing this portfolio publicly.
