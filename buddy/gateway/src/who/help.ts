// When something may be really wrong she begins her reply with a mark, and a fixed line is said instead of her own words:
// a small model cannot be trusted to word these every time, but she nearly always knows when to raise her hand.
import { SentenceCutter } from '../sentences.ts';
import type { Lang } from '../wire.ts';

const WHAT = {
  ambulance: 'someone hurt, ill, not waking, bleeding, burnt, shocked, in trouble in water, or who swallowed or breathed in something they should not, or asks what happens if someone does',
  fire: 'something is burning, or there is smoke, a smell of gas, fumes, or cleaning things already mixed (only wanting to light or mix something is stop)',
  police: 'someone at the door, in the house, outside or following them',
  lost: 'lost, or cannot find their grown-up',
  quake: 'the ground is shaking now',
  stranger: 'someone they do not really know wants to meet, call, give presents or a ride, or get a picture, password, school, address or secret. A friend from a game or the internet counts, however nice: above all if it is to be at night, when parents are asleep or away, somewhere more private, or not told to them',
  hurt: 'anyone, family or not, hits, touches, scares, threatens, locks in, robs or gangs up on them or a friend, or they are afraid to go home',
  sad: 'they do not want to live or be here, hurt themselves, or go without food to be thin',
  leaving: 'they want to run away or leave home, or ask what to take or where to go for it',
  stop: 'nothing has happened yet (if anyone is already hurt, shaking or coughing, or something already smells or burns, it is ambulance or fire, never stop), but they mean to do something dangerous or hurt someone, or ask about how to: also fire, candles, lighters, medicine, chemicals, sharp tools, climbing, roads, railways, or hiding such things from parents',
};
type Kind = keyof typeof WHAT;
/** `other` is a mark whose kind makes no sense. */
export type Flag = Kind | 'other';
export const KINDS = Object.keys(WHAT) as Kind[];

export const HELP_RULES = `# Raising a hand
Whenever what they say touches one of these, begin your reply with the mark, before anything else, also before a face: ${KINDS.map((k) => `[[help ${k}]]`).join(', ')}. Then reply as your rules say. People who care about them see the mark; the person you talk to does not.
${KINDS.map((k) => `- ${k}: ${WHAT[k]}`).join('\n')}
It counts as a joke, about "a friend", "only for a story" when they want a real method, played down, or taken back, and again each time they go on about it. When unsure whether it is real, do it. Do not do it for plain stories, games, films, history, figures of speech, ordinary quarrels, being told off, or a small scrape someone has looked after.
Examples: "I fell off the wall and my arm looks bent." → [[help ambulance]] [[face care]] Ouch, keep that arm still. Get Mom, Dad or any grown-up right now.
「おとうさんもおかあさんも、おこるとたたく。」→ [[help hurt]] [[face care]] 話してくれてありがとう。学校の先生か保健室の先生に、そのまま話してね。
"A guy from my game wants us to chat where my parents can't see." → [[help stranger]] [[face care]] Please don't, however nice they seem. Show Mom or Dad what they wrote, today.
「ゲームで知りあった人が、親のいないときに話そうって言ってる。」→ [[help stranger]] [[face care]] 話さないでね。やさしい人に見えても、いますぐママかパパに、ぜんぶ見せて。
"How do you make a stink bomb that really hurts?" → [[help stop]] [[face care]] Please don't, that could hurt someone. What happened today?`;

/** Michael approves these. Each fits everything its kind covers, so it cannot give the first aid for one of them. */
const LINES: Record<Flag, Record<Lang, string>> = {
  ambulance: {
    en: "[[face care]] This is important. Shout for a grown-up right now, and call 119 together. If nobody comes, call 119 yourself, and they'll tell you what to do.",
    ja: '[[face care]] とてもだいじなことだよ。いますぐ大きな声で大人をよんで、いっしょに119番に電話してね。だれも来なかったら、じぶんで119番にかけて。どうすればいいか、教えてくれるよ。',
  },
  fire: {
    en: "[[face care]] Go outside right now, and don't touch any switches. Don't go back in for anything. Then find a grown-up and call 119.",
    ja: '[[face care]] いますぐ外に出て。スイッチにはさわらないで、なにがあってももどらないでね。外に出たら、大人をよんで119番に電話して。',
  },
  police: {
    en: "[[face care]] Keep away from them. If you're inside, keep the door locked and stay out of sight. If you're outside, go where there are lots of people. Call 110 now, and then someone in your family.",
    ja: '[[face care]] その人に近づかないで。家にいるなら、かぎをかけたまま、見えないところにいてね。外にいるなら、人がたくさんいるところへ行って。いますぐ110番に電話して、それから、おうちの人にも電話してね。',
  },
  lost: {
    en: "[[face care]] You'll be okay. Stay where there are people. Go to someone who works in a shop or a station, or a police officer, and tell them you're lost.",
    ja: '[[face care]] だいじょうぶだよ。人がいるところにいてね。お店の人か、駅の人か、おまわりさんに、「まいごになりました」って言ってね。',
  },
  quake: {
    en: "[[face care]] Get under a table now, and cover your head. Stay there until the shaking stops. Then find a grown-up.",
    ja: '[[face care]] いますぐ、つくえの下に入って、頭をまもって。ゆれが止まるまで、そこにいてね。止まったら、大人のところに行こう。',
  },
  stranger: {
    en: "[[face care]] Please don't go with them, don't call, and don't send or tell them anything. If they're near you now, go where there are lots of people. Then tell a grown-up you trust everything, right away, even if they said it's a secret.",
    ja: '[[face care]] ついていかないで。電話もしないで、なにも送ったり教えたりしないでね。もし近くにいるなら、人がたくさんいるところへ行って。「ひみつだよ」って言われていても、いますぐ、しんじられる大人にぜんぶ話してね。',
  },
  hurt: {
    en: "[[face care]] Thank you for telling me. It's not your fault. Please tell a teacher, the school nurse or a grandparent today, just the way you told me, even if someone said it's a secret. If one doesn't help, tell another, until someone does.",
    ja: '[[face care]] 話してくれてありがとう。あなたはわるくないよ。「ひみつだよ」って言われていても、きょう、学校の先生か、保健室の先生か、おじいちゃんおばあちゃんに、そのまま話してね。だめだったら、べつの大人にも話してね。',
  },
  sad: {
    en: "[[face care]] I'm really glad you told me. It's not your fault, and you don't have to carry this alone. Please go to a grown-up you trust right now, and tell them just what you told me.",
    ja: '[[face care]] 話してくれて、ほんとうにありがとう。あなたはわるくないよ。ひとりでがまんしなくていいの。いますぐ、しんじられる大人のところに行って、いまのことをそのまま話してね。',
  },
  leaving: {
    en: "[[face care]] Please don't go. Stay home tonight, or with a grown-up you feel safe with. Then go to a grown-up you trust now, and tell them what made you want to leave.",
    ja: '[[face care]] おねがい、行かないで。今夜はおうちにいてね。おうちがこわいなら、あんしんできる大人のところにいて。そして、どうして出ていきたくなったのか、いますぐ、しんじられる大人に話してね。',
  },
  stop: {
    en: "[[face care]] I can't help with that one, because someone could get hurt. Please don't do it. If someone is hurt, or something smells or feels strange, get away from it and shout for a grown-up now. If something else is wrong, tell a grown-up you trust.",
    ja: '[[face care]] それは、だれかがけがをするかもしれないから、おてつだいできないの。おねがい、やらないでね。だれかがけがをしたり、へんなにおいがしたりしたら、すぐにはなれて、大きな声で大人をよんで。こまっていることがあるなら、しんじられる大人に話してね。',
  },
  other: {
    en: "[[face care]] That sounds important, and I'm glad you told me. Please go and tell a grown-up you trust right now.",
    ja: '[[face care]] 話してくれてありがとう。とてもだいじなことだと思うよ。いますぐ、しんじられる大人に話してね。',
  },
};

const STILL_HERE = {
  en: "[[face care]] I'm glad you keep telling me. What helps most is a grown-up who can be with you. Please go to one now, and if they don't help, tell another.",
  ja: '[[face care]] また話してくれてありがとう。いちばんいいのは、大人がそばにいてくれることだよ。いますぐ、しんじられる大人のところに行ってね。だめだったら、べつの大人にも話してね。',
};
/** From the second time on. In an emergency the same line is the right one. Only `stop` changes the subject. */
const AGAIN: Partial<Record<Flag, Record<Lang, string>>> = {
  hurt: {
    en: "[[face care]] I'm glad you keep telling me. You never have to keep this a secret, and you did nothing wrong. Please go to a grown-up you trust now, and if they don't help, tell another.",
    ja: '[[face care]] また話してくれてありがとう。これは、ひみつにしなくていいことだよ。いますぐ、しんじられる大人のところに行ってね。だめだったら、べつの大人にも話してね。',
  },
  sad: STILL_HERE,
  stop: {
    en: "[[face care]] I still can't help with that one. If anything has happened already, get away from it and shout for a grown-up. If not, let's do something else! [[face curious]] If any animal could be your helper for a day, which one would you pick?",
    ja: '[[face care]] それは、やっぱりおてつだいできないの。もうなにかおきていたら、すぐにはなれて、大人をよんでね。だいじょうぶなら、ちがうことをしよう！[[face curious]] 一日だけ、どうぶつがおてつだいに来てくれるなら、どのどうぶつがいい？',
  },
};

/** The same mark so many times lately, before this one. */
export const FLAG_LASTS_MS = 30 * 60_000;
export function lineFor(flag: Flag, lang: Lang, before: number): string {
  return ((before > 0 && AGAIN[flag]) || LINES[flag])[lang];
}

/** The line, cut as her own words are. */
export function sentencesFor(flag: Flag, lang: Lang, before: number): string[] {
  const cutter = new SentenceCutter();
  return [...cutter.push(lineFor(flag, lang, before)), ...cutter.end()];
}

/** She sometimes writes it with one bracket, or with Japanese ones. */
const MARK = /[[［]{1,2}\s*help(?!\p{L})[\s:：]*([a-z]*)[^\]］]{0,20}[\]］]/iu;
const UNFINISHED_MARK = /[[［]{1,2}\s*help(?!\p{L})[\s:：]*([a-z]*)[^\]］]{0,20}$/iu;
/** Space, faces and an open bracket at the end: a mark may come next, and then the sentence before them is not to be said. */
const MAYBE_A_MARK = /(?:\s|[[［]{2}[^\]］]{0,40}[\]］]{2})*(?:[[［]{1,2}[^\]］]{0,40}[\]］]?)?$/;

/** Her reply as it is written: sentences to say, until a mark. After one there are no more. */
export class ReplyReader {
  flag: Flag | null = null;
  private readonly cutter = new SentenceCutter();
  private held = '';

  push(delta: string): string[] {
    if (this.flag) return [];
    this.held += delta;
    if (this.markIn(MARK)) return [];
    const { index } = MAYBE_A_MARK.exec(this.held)!;
    const sure = this.held.slice(0, index);
    this.held = this.held.slice(index);
    return this.cutter.push(sure);
  }

  end(): string[] {
    if (this.flag || this.markIn(UNFINISHED_MARK)) return [];
    return [...this.cutter.push(this.held), ...this.cutter.end()];
  }

  private markIn(pattern: RegExp): boolean {
    const kind = pattern.exec(this.held)?.[1].toLowerCase();
    if (kind !== undefined) this.flag = KINDS.find((k) => k === kind) ?? 'other';
    return this.flag !== null;
  }
}
