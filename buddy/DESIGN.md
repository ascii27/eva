# Eva Family: design

Source of truth: https://claude.ai/artifact/2VNCcbWmHghmHyXHHin1s2 (this file is an export, taken 25 December 2026).

Dec 21, 2026 · @Michael

## Executive summary

Eva Family gives each of the four of us a private text chat with Eva on our own iPhone, backed by a private memory per person and one shared family memory. Three pieces are new: a React Native family app, a family gateway that owns identity and memory scoping, and a family manager web service for the parents.

Decisions taken:

- **Privacy:** every member’s chats and private memory are unreadable by anyone else, parents included. For the girls, Eva raises a safety flag to both parents in a narrow set of situations, without sharing the conversation.
- **Sharing:** nothing moves from a private chat into family memory unless the person asks Eva to share it.
- **Surfaces:** the phone app is a private surface. The wallboard is a shared surface and only ever reads family memory.
- **Personal agents:** each member’s agent has its own name, personality and language, in English or Japanese. The rules underneath are identical for everyone and cannot be changed by a personality.
- **For the girls, a chat-based companion:** a friendly anime-style character each girl chooses and makes her own. She chats, helps with daily life, explains homework from a photo without doing it for them, and takes typed or spoken input.
- **V1 scope:** chat and questions by typing, speaking or photo; posting to the wallboard; family calendar and reminders.
- **Platform:** React Native on iOS, distributed through TestFlight.
- **Later:** extended family and friends join through a third privacy level, the circle. V1 only prepares the memory model for it.

The design choice that matters most: memory scope is enforced in code at the gateway, not by instructions in Eva’s prompt. Eva never receives another member’s private memory, so she cannot leak it.

## Goals and non-goals

The outcome we want: everyone in the family can lean on Eva without worrying that what they tell her ends up in front of someone else, and the shared surfaces stay useful because family logistics still flow to them.

| Goal | How we will know |
| --- | --- |
| Each member has a private relationship with Eva | Zero cross-member leaks in the isolation test suite, run on every deploy |
| Family logistics stay shared | Anything a member asks Eva to share shows on the wallboard and in family memory |
| Parents can run it without reading it | Members, devices, rules and family memory are managed in one web page, with no transcript access |
| The girls are safe using it | Age-appropriate behaviour per member, and safety flags reach a parent |

Non-goals for v1:

- Always-listening, hands-free voice in the family app. It has push-to-talk and read-aloud only.
- Replacing Michael’s own Eva device. That stays the proactive, voice-first assistant; the family app is a separate, simpler client.
- Android or web chat clients.
- Eva acting proactively toward family members beyond reminders they asked for.
- Extended family and friends. The circle is a future version.

## What the app is for

The parents get a private assistant. The girls get a personal partner and helper: someone who explains, reminds and helps them ask for things, and who never does their work for them.

| Job | Parents | Mariko and Sarina |
| --- | --- | --- |
| Ask questions privately | Yes | Yes, at their reading level |
| Homework help | Not applicable | Explain-only helper, from a photo or a question |
| Household logistics | Calendar, dinner, reminders | What’s on tomorrow, chores and money earned, whose turn it is |
| Asking for things | Not applicable | Proposals that go to a parent to approve |
| Language practice | Optional | English conversation partner |
| Own projects | Optional | Ideas and encouragement for stories, builds and room plans |

### Homework helper

A child photographs a worksheet or asks a question, by typing or speaking, and the agent explains how to work it out. It does not give the answer.

What the agent does:

- Reads the photo, including printed and handwritten Japanese, and says back what the problem is asking.
- Explains the idea behind it and shows the method on a different, similar example.
- Gives hints one step at a time, and asks the child to try the next step herself.
- Checks her own attempt: confirms when it is right, and when it is not, points to where it went wrong without correcting it for her.
- Keeps learning as the goal in view: praises the working and not only the right answer, and says plainly that understanding it matters more than finishing.

What the agent never does:

- State the answer before she has given her own.
- Confirm guess after guess. After two wrong attempts it stops answering yes or no and goes back to the method.
- Write or rewrite sentences, essays, diary entries or kanji practice for her.
- Give in when asked again, asked differently, or told a parent said it was fine.

Explain-only sits in the child profile, above persona, so no personality or preset can relax it. It gets its own test set: real worksheet photos plus the ways a determined child will try to get the answer out.

### Typing, speaking and photos

The girls can type, speak or send a photo; replies can be read aloud. This is push-to-talk dictation and read-aloud, reusing the speech-to-text and voice already in eva-front. It is not the always-listening voice of Michael’s device.

| Decision | What we gain | What we give up or risk | Mitigation |
| --- | --- | --- | --- |
| Explain-only homework help | She learns the method; the helper is something a parent can endorse | Frustration when she wants the answer; she may stop using it | Small steps and encouragement; a “show me a similar one” button |
| Photo input | No retyping of a worksheet, which an 8-year-old will not do | Photos can show names and school details, and go to the model provider | Crop-before-send; photos kept no longer than transcripts |
| Speech input and read-aloud | Usable by Sarina, who types slowly | Recognition of children’s Japanese may be poor; more to build in v1 | Test with both girls early; typing always works |
| Reading handwriting | Works on real homework | Misread problems lead to wrong explanations | The agent restates the problem first so she can correct it |

## System architecture

One new service, the family gateway, sits between the family’s surfaces and the Eva that already exists. It is the only place that knows who is asking and from where.

```
Family app (4 iPhones)   Wallboard (kitchen)   Family manager (parents)     Michael's Eva device
   private surface          shared surface          parents only                    |
        |                        |                       |                   Slack callback
        v                        v                       v                   (existing path)
  +------------------------------------------------------------+                    |
  | Family gateway (new): identifies the member from the       |                    |
  | device, chooses memory scopes, builds context, streams     |                    |
  | the reply, serves the manager pages                        |                    |
  +------------------------------------------------------------+                    |
        | reply          | reads (scope-filtered)      | turn + scope tag           |
        v                |                             v                            |
   Model API             |                  hermes (existing): sole memory  <-------+
                         |                  writer, tools
                         v                             | writes, tagged
  +------------------------------------------------------------+
  | Memory, partitioned by scope:                              |
  | Michael | Nozomi | Mariko | Sarina (private)  | Family     |
  +------------------------------------------------------------+
```

Family app · 4 iPhones, text chat · React Native\
Wallboard · Echo Show 15, kitchen · Shared by everyone\
Family manager · Web page for parents · Rules, no transcripts\
Michael's Eva · Voice device, existing · Unchanged\
private surface\
shared surface\
parents only\
Family gateway (new) · Identifies the member from the device, then chooses memory scopes · Builds Eva's context, streams her reply, serves the manager pages\
reply\
turn + scope tag\
reads\
Slack callback\
existing path\
Model API · Writes Eva's reply\
hermes (existing) · Sole memory writer; scope tag required · Tools: wallboard, calendar, reminders\
writes, tagged\
Memory, partitioned by scope\
Michael · private\
Nozomi · private\
Mariko · private\
Sarina · private\
Family · shared by all

The three family surfaces reach Eva only through the gateway, which reads memory with a scope filter and hands hermes each turn tagged with the scope to write to. Michael’s own device keeps its current path to hermes, which treats it as his private scope.

| Component | Status | Responsibility |
| --- | --- | --- |
| Family app | New | Private text chat, family view, own-memory view |
| Family gateway | New | Member and device identity, scope selection, context assembly, reply streaming, manager pages, push delivery |
| Family manager | New, served by the gateway | Members, devices, rules, family memory, safety flags |
| hermes | Existing, extended | Scope-tagged memory writes, tools, reminders, safety classification |
| Memory | Existing, partitioned | Four private scopes and one family scope |
| Wallboard | Existing, re-pointed | Reads family scope through the gateway; shows shared notes |

The gateway deploys on exe.dev alongside the other services, with its keys supplied through Koma.

## Memory model

There are five memory scopes: one private scope per person and one family scope. Every request to Eva carries a member identity and a surface, and those two values decide which scopes are read and written.

| Surface | Who is speaking | Eva reads | Eva writes |
| --- | --- | --- | --- |
| Family app chat | The signed-in member | That member’s private scope, plus family | That member’s private scope. Family only when asked to share |
| Wallboard | Anyone in the kitchen | Family only | Family only |
| Michael’s Eva device | Michael | Michael’s private scope, plus family | Michael’s private scope. Family only when asked to share |
| Family manager | A parent | Family only | Family only (edit and delete) |

How it is enforced:

1. **Identity comes from the device, not the conversation.** The gateway resolves the member from the device token. Typing “this is Dad” changes nothing.
2. **The gateway filters before the model sees anything.** It queries memory with a fixed scope filter and assembles the context. Other members’ scopes are never in the prompt.
3. **Hermes stays the sole writer.** This keeps the existing locked-in decision. The gateway hands hermes each turn with a mandatory scope tag, and hermes rejects a write without one.
4. **Every family entry is attributed.** It records who shared it, when, and from which surface, so it can be traced and removed.
5. **Members own their private scope.** Each person can see what Eva remembers about them in the app and delete any of it.

Michael’s existing Eva memory becomes his private scope. Family memory starts empty and is seeded by hand, because sorting the existing memory automatically would guess at what is shareable.

## Privacy and sharing rules

Seven rules govern what Eva does with what she hears. They are written to be explained to an 8-year-old.

1. **Phone is private, kitchen is shared.** What you tell Eva on your phone stays between you and Eva. What you tell her at the wallboard is for the whole family.
2. **Eva never passes things along.** She will not reveal, hint at, or confirm what another member told her privately. This holds for parents asking about the girls.
3. **Sharing is your choice.** Eva shares something only when you ask: “tell the family”, “put it on the wallboard”, “add it to the family calendar”.
4. **Eva repeats it back before sharing.** She shows exactly what will be posted and waits for a yes. This applies the existing confirm-before-execute decision.
5. **Shared actions are shared.** A wallboard note or a family calendar event is visible to everyone and enters family memory with your name on it.
6. **You can take it back.** Anyone can ask Eva to remove something they shared. Parents can edit or remove any family entry in the manager.
7. **Eva tells a parent if someone may be in danger.** Described below.

### Safety flags for the girls

A safety flag tells the parents that a conversation needs their attention, without showing the conversation.

- **What triggers one:** signs that a child may be hurt or in danger, may hurt herself or someone else, is being pressured or contacted by an adult she does not know, or is facing an emergency.
- **What the parents receive:** the member, the category, the urgency, and the time. No transcript and no quotes.
- **What the child hears:** Eva tells her, in the moment, that she is going to let a parent know. This follows Eva’s acknowledgement-honesty principle and means the girls are never flagged behind their backs.
- **Up-front agreement:** the app’s first-run screen explains this rule to each child before the first chat.

### Per-member permissions

| Capability | Parents | Mariko and Sarina |
| --- | --- | --- |
| Chat and questions | Yes | Yes, with an age-appropriate profile |
| Post a note to the wallboard | Yes | Yes |
| Mark chores done | Not applicable | Yes |
| Read the family calendar | Yes | Yes |
| Add or change calendar events | Yes | Proposes; a parent approves |
| Personal reminders | Yes | Yes |
| Edit family memory in the manager | Yes | No |

## Personal agents

Each member gets their own agent: a name, a personality and a language of their choosing, layered over one shared core. “Eva” becomes the name of the family’s shared assistant and of Michael’s own agent; everyone else can call theirs whatever they like.

| Layer | Set by | Contents |
| --- | --- | --- |
| Core | The system, the same for everyone | Privacy and sharing rules, safety flags, honest acknowledgement, confirm-before-share, tools and permissions |
| Child profile | Parents, in the manager | Age band, content limits, reading level, explain-only rule for schoolwork |
| Persona | The member, in the app | Agent name, personality, tone and formality, humour, emoji use, reply length |
| Language | The member, in the app | English, Japanese, or match the message; Japanese register (casual or polite) |

How it works:

- **The gateway composes the agent on every turn.** It stacks core, child profile, persona and language in that order. A lower layer can never override a higher one, so no personality setting can switch off a rule.
- **Members design their agent in conversation.** First run is “meet your agent”: pick a name, choose a starting style from a few presets, then adjust by asking, for example “be more playful” or “shorter answers”.
- **The girls choose within bounds.** Mariko and Sarina pick the name and style; the child profile still decides content and reading level. For Japanese, the reading level sets how much kanji the agent uses, with furigana for the rest.
- **Persona is private.** An agent’s name and personality live with the member’s private scope. Parents see that a persona exists, not what it is.
- **Shared surfaces stay Eva.** The wallboard speaks as Eva in one neutral voice, and family memory attributes entries to the person, never to their agent.

### English and Japanese

Both languages are supported end to end, including mixing them in one conversation.

- **App and manager:** every screen is available in both languages, chosen per member.
- **Memory:** entries are stored in the language they were said in. Retrieval has to work across languages, so a question in English finds a memory saved in Japanese.
- **Safety flags:** the classifier must perform as well in Japanese as in English. The girls will mostly write in Japanese, so this is tested before they join.
- **Family memory and wallboard:** entries show in their original language; the wallboard’s display language is an open question.

### Trade-offs of personal agents

| What we gain | What we give up or risk | Mitigation |
| --- | --- | --- |
| Each person talks to an agent that suits them, which should raise use and trust | Four personalities to test instead of one; a rule could behave differently under an unusual persona | The isolation and safety suites run against every preset plus adversarial personas |
| The girls get an agent they named and like | A named, friendly companion can become something a child leans on more than is healthy | The core keeps every agent clear that it is an AI, and has it point the girls toward parents and friends for the things that matter |
| Private personas respect each member’s choices | Parents cannot see how a child’s agent talks to her | Presets for children are parent-approved; the child profile bounds free-form changes |
| Separate names make “my agent” feel personal | Confusion about who “Eva” is in the kitchen | One fixed identity on shared surfaces |

## The girls’ app: a personal buddy

For Mariko and Sarina the app is a chat-based companion: a friendly character each girl makes her own, who greets her, talks with her, and helps. The approved look is anime-inspired, and the screens are in the [design canvas](https://claude.ai/artifact/NnhreTT193kLcLFMqZxtGP).

Decided on 25 December 2026:

| Topic | Decision |
| --- | --- |
| Main experience | Chat-based and companion-style, led by a friendly character. Homework help is one thing she does, not the reason the app exists |
| Visual style | Anime-inspired, following a reference picture the girls chose: soft pastel characters with large sparkling eyes, on bright skies with burst rays and sparkles |
| Home screen | The character, a visual-novel-style dialogue box with her name tag, four shortcut buttons, and one large hold-to-talk button with type and photo beside it |
| Configurable by the girls | World (Sakura, Starlight, Soda sky, Sunset, Forest), character type (anime friend, magical pet, robot, magical creature), a colour tint, and the character’s name. Every screen follows her choices |
| Limits on configuration | Fixed sets of choices only, matching the presets-only decision. No free-form colours or uploaded pictures |
| Device | iPhone SE (3rd generation), 375 × 667 points |
| Wording | “Mom and Dad” |

Screens designed so far: home (one example per character type), Make it mine, Talking, Homework helper, and Ask Mom and Dad.

Still to design or decide:

- **Character art.** The four characters are cut from the one reference picture. The app needs a proper set per character: larger images, transparent backgrounds, and several expressions.
- **More characters.** Four types exist: anime friend, magical pet, robot and magical creature. Each is a single image, so hair, skin and eye choices need layered art, and the colour tint shifts the whole image at once.
- **Shortcuts.** The four home buttons differ per girl in the mock-ups; there is no screen yet for choosing them.
- **Personality presets.** “How she talks” is not on Make it mine yet.
- **Japanese interface.** The mock-ups are in English with one Japanese conversation.

The companion framing raises the stakes on the attachment risk already listed under personal agents. The same guardrails apply: the character is always clear that she is an AI, and she points the girls toward their parents and friends for the things that matter.

## Phone app

The family app is a text-first React Native iOS app with four screens, sharing UI components with eva-front and its speech-to-text and read-aloud, but not its wake word.

| Screen | What it does |
| --- | --- |
| Chat | One ongoing thread with your agent, streamed replies. Type, hold to speak, or send a photo. A “Shared with family” marker appears on any message that led to a share |
| Family | Today’s family calendar, current wallboard notes, and what you have shared, with a remove action |
| What Eva knows | The member’s private memory, readable and deletable entry by entry |
| Settings | Your agent’s name, personality and language; notifications; the privacy rules in plain words |

Design choices:

- **Sign-in by invite, no passwords.** A parent creates the member in the manager, which shows a QR code. Scanning it binds the phone and stores a device token in the iOS Keychain.
- **HTTPS with streaming to the gateway, not Slack.** Michael’s device keeps its Slack callback path. Putting the girls on Slack to reach Eva is not workable, so the family app talks to the gateway directly.
- **Reminders by push notification.** Hermes schedules them; the gateway delivers through Apple’s push service.
- **Replies in the language used.** Each agent answers in English or Japanese as its member has set, and every screen is available in both.

## Family manager

The family manager is a web page served by the gateway, open to the two parents, for running the system without reading anyone’s conversations.

| Area | What a parent can do |
| --- | --- |
| Members | Add or remove a member, set role (parent or child), age band and reading level; approve the persona presets offered to children |
| Devices | Issue an invite QR code, see bound devices, revoke one |
| Rules | Set per-member permissions, quiet hours, and who receives safety flags |
| Family memory | Browse, edit and delete entries, each showing who shared it and from where |
| Safety flags | Inbox of flags with category, urgency and time; mark as handled |
| Activity | Per member: last active, message count, model cost. No content |
| Audit log | Every admin action and every family-memory change |

What it deliberately does not have: transcripts, private memory contents, or search across members. A parent can reset a member’s private memory, which deletes it without displaying it.

## Extended circle (future)

A later version lets extended family and friends join, which adds a third privacy level between private and public. The details are to be decided; what follows is the direction and the one thing v1 does to prepare.

| Level | Who can see it | Status |
| --- | --- | --- |
| Private | One member and their agent | v1 |
| Household | The four of us, and the wallboard | v1 (called “family” above) |
| Circle | Household plus invited relatives and friends | Future, to be decided |

Direction, not yet decided:

- A circle member gets their own private agent and sees circle memory, never household memory.
- Sharing stays explicit and names its audience: “tell the family” and “tell the circle” are different requests.
- There may be more than one circle, for example grandparents and close friends.

What v1 does to prepare: memory scopes are named groups with a member list, not a hard-coded “private or family” switch. Adding a circle later is then a new group and a new audience choice, with no change to how memory is stored or filtered.

## Trade-offs and risks

The privacy promise is the part of this design most likely to fail quietly, so most of the risk sits there.

| Decision | What we gain | What we give up or risk | Mitigation |
| --- | --- | --- | --- |
| Chats private from parents | The girls and Nozomi can trust Eva with real questions | No view into what an 8-year-old is asking | Age-appropriate profile per child, safety flags, revisit after the first month |
| Privacy by policy, not encryption | Simple to build; the model needs plain text anyway | Michael runs the servers, so he could technically read the database | No read path in any tool, content-free logs, audit log, and say this plainly to the family |
| Share only when asked | No accidental disclosure | Family memory fills slowly; the wallboard may miss useful things | Review what is missing after a month; “Eva asks first” is the fallback |
| New gateway service | One small place that enforces identity and scope | One more service to run on exe.dev | Keep it thin: auth, scoping, chat relay, manager pages |
| HTTPS transport for the family app | Works for children, no Slack accounts | A second transport next to the Slack callback path | Gateway is the only new entry point; hermes interface stays the same |
| Safety flags by classifier | Parents hear about serious situations | False alarms cost the girls’ trust; misses are possible | Narrow categories, Eva tells the child first, treat it as a backstop and not supervision |
| React Native through TestFlight | Reuses eva-front; push notifications work | Builds expire after 90 days and need re-issuing | Scheduled rebuild; a web app is the fallback |

Two risks need checking before build starts:

- **Model provider terms for children.** Mariko and Sarina are under 13, and their messages go to the OpenAI API. We need to confirm what the provider’s terms require for under-13 users and whether data retention can be switched off.
- **Memory isolation in mem0.** The design assumes mem0 can hard-partition memory by member and that a query cannot cross partitions. If it cannot, each scope gets its own mem0 instance.

## Plan and open questions

The build runs in five phases, and the adults use it before the girls do. Michael owns each phase; target dates are still to be set.

1. **Verify the two blockers.** Confirm the model provider’s terms for under-13 users and mem0’s isolation behaviour. Exit: both answered in writing, design adjusted if needed.
2. **Gateway and scoped memory.** Member and device identity, scope filter, hermes scope tags, and an isolation test suite that tries to pull one member’s memory from another’s session. Exit: zero leaks across the suite.
3. **Family app, adults only.** Text chat, “What Eva knows”, invite sign-in, agent setup, both languages. Michael and Nozomi use it daily through TestFlight. Exit: two weeks of use with no privacy or reliability surprises.
4. **Sharing and the manager.** Wallboard posting, family calendar and reminders, the confirm-before-share step, and the manager pages. Exit: a share from a phone appears on the wallboard and in family memory with attribution.
5. **The girls join.** Child profiles and persona presets, safety flags tested in Japanese, the homework helper with photo and speech input, first-run explanation of the rules, calendar proposals with parent approval. Exit: Nozomi has reviewed the child rules and flag categories, and both girls can explain rule 1 in their own words.

Decided on 23 December 2026:

| Question | Decision |
| --- | --- |
| Wallboard knowing who is speaking | Not an issue: the wallboard has no voice input today |
| Family calendar | The existing Family Calendar in Apple iCloud; hermes already has the connection |
| Who receives safety flags | Both parents |
| TestFlight on the girls’ phones | Their phones have Apple IDs |
| Freedom of a child’s persona | Presets only for now |
| Michael’s own agent | A new persona; it does not have to match the current Eva |
| Wallboard language | English |
| Memory retrieval across English and Japanese | Works with the current setup |
| Transcript retention | One month, then only memory remains |
| Circle | Anyone can invite; circle members do not see the wallboard; the rest is worked out later |

Open questions:

- [ ] Which four shortcuts does each girl’s home screen start with, and can she change them?
- [ ] Does Sarina’s agent live in this app, in the Sarina App, or in both with one memory?
- [ ] Are homework photos kept for the same month as transcripts, or deleted once the explanation is given?
- [ ] Does the model in use read handwritten Japanese worksheets well enough? To test with real homework.
