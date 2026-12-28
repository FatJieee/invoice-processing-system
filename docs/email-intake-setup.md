# Setting up email intake and notifications

Do these once. Every account, password and key here is yours to create and enter.

## 1. Keys in `.env`

```
INGEST_API_KEY=<at least 32 random characters>
TELEGRAM_BOT_TOKEN=<from BotFather>
TELEGRAM_CHAT_ID=<the chat that receives messages>
```

To make a random key:

```
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Restart the app after changing `.env`.

## 2. Telegram

1. In Telegram, talk to **@BotFather**, send `/newbot` and follow the questions. It gives you the token.
2. Create a group, add the bot to it, and send a message there that starts with `/`, such as `/hello`.
3. Open `https://api.telegram.org/bot<token>/getUpdates` in a browser. `chat.id` in the answer is the chat id (group ids are negative). That address contains your token, so do not share it or a screenshot of it.

## 3. A mailbox for invoices

Use a new Gmail account that receives nothing else: the workflow is given access to the whole mailbox, and anyone who knows the address can send it a PDF, which costs one model call.

In that mailbox, create a label named `ips-processed`.

## 4. Google Cloud access for n8n

1. In [Google Cloud Console](https://console.cloud.google.com/), signed in as the new account, create a project and enable the **Gmail API**.
2. Set up the OAuth consent screen with user type **External**.
3. Leave the publishing status at **Testing** and add the invoice mailbox under **Audience → Test users**. In "Testing", Google ends the authorisation after 7 days: then open the Gmail credential in n8n and connect it again. Publishing to "In production" removes that limit, but needs a homepage and a privacy policy address, so it waits until the system is deployed.
4. Create an OAuth client of type **Web application**. Take the redirect URL from the n8n credential screen in the next section and add it to the client.

## 5. n8n

n8n needs **Node 24 or later** (the app itself runs on 22.13).

```
pnpm n8n
```

The first start downloads n8n and takes a long while. Then open http://localhost:5678. n8n is reachable from this computer only.

1. Create the owner account n8n asks for.
2. **Import from file**: `n8n/email-intake.json`.
3. In each Gmail node, create a **Gmail OAuth2** credential with the client id and secret, and connect the invoice mailbox. Google warns that the app is not verified; it is your own, so continue.
4. In the HTTP Request node, create a **Header Auth** credential: name `Authorization`, value `Bearer <your INGEST_API_KEY>`.
5. In the "Add label" node, pick `ips-processed`.
6. Activate (publish) the workflow.

Emails that arrive while the computer or n8n is off stay in Gmail and are picked up on the next run.

## When something does not arrive

- The review link in a message opens only on this computer until the system is deployed.
- An email without the `ips-processed` label has not been fully delivered. To see why, open the workflow in n8n, run it by hand (**Execute workflow**) and open "Send to app": `401` means the key in n8n and in `.env` differ, and no reply means the app is not running.
- Scheduled runs are not kept in n8n's executions list, so that it does not store a copy of every email and PDF. Runs you start by hand are kept.
- Gmail may file an invoice under Spam, which the workflow does not read. Check there, or add a filter in the mailbox that never sends mail with attachments to Spam.
- The authorisation ends after 7 days in "Testing", and after a password change on the Google account: connect the credential again. Mail waits in Gmail meanwhile.
