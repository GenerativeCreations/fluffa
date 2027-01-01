# Chat votes

Lets a Twitch or YouTube chat vote during one match. It only reads chat and never posts to it. Run one
copy per channel, outside the website, and keep every token out of the repository.

## Which match

| Variable | Meaning |
| --- | --- |
| `FLUFFA_CHAT_MATCH_URI` | The database's address. It must be `wss://` unless it is on this computer |
| `FLUFFA_CHAT_MATCH_DATABASE` | The database's name, such as `fluffa` |
| `FLUFFA_CHAT_MATCH_ID` | The match's number |
| `FLUFFA_CHAT_MATCH_TOKEN` | Optional identity token |

## Twitch

| Variable | Meaning |
| --- | --- |
| `FLUFFA_TWITCH_CLIENT_ID`, `FLUFFA_TWITCH_CLIENT_SECRET` | Your Twitch app |
| `FLUFFA_TWITCH_USER_ID` | The number of the account that reads |
| `FLUFFA_TWITCH_BROADCASTER_USER_ID` | The number of the channel to read |
| `FLUFFA_TWITCH_GRANT_FILE` | Where the sign-in is kept: a full path outside the repository, in a folder only you can open |
| `FLUFFA_TWITCH_ACCESS_TOKEN` | Used when there is no grant file. It isn't refreshed |

## YouTube

| Variable | Meaning |
| --- | --- |
| `FLUFFA_YOUTUBE_CLIENT_ID`, `FLUFFA_YOUTUBE_CLIENT_SECRET` | Your Google desktop app, with YouTube Data API v3 on |
| `FLUFFA_YOUTUBE_LIVE_CHAT_ID` | The live chat's ID, which is not the video's address |
| `FLUFFA_YOUTUBE_GRANT_FILE`, `FLUFFA_YOUTUBE_ACCESS_TOKEN` | As for Twitch |

## Sign in once, then run

Set `FLUFFA_CHAT_OAUTH_REDIRECT_URI` to `http://127.0.0.1:PORT/oauth/callback`, with a free port above 1023.
Twitch needs the same address in your app's settings.

```sh
bun services/chat-ingestion/oauth-cli.ts twitch --prepare      # checks the settings
bun services/chat-ingestion/oauth-cli.ts twitch --authorize    # prints an address to open
bun services/chat-ingestion/twitch-cli.ts                      # reads chat until you stop it
```

For YouTube, use `youtube` in place of `twitch`. The tests use pretend chats: `bun test tests/chat-ingestion.test.ts`.
