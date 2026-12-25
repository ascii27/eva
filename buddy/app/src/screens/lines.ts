// The fixed lines she speaks until there is a model behind her. All of them are the prototype's (rig.js), its tokens
// rewritten as [[...]] and its pauses left out.
import { topicOf, type Topic } from '../behaviour/mood';
import type { CharacterId } from '../character/types';

const HELLO: Record<CharacterId, string> = {
  luna: "[[face joy]]Hi! I'm Luna! [[wave]]Poke me, type to me, or hold the button to talk.",
  mochi: "[[face joy]]Hi hi! I'm Mochi! [[wave]]Pet my ears, type to me, or hold the button to talk. [[face curious]]Let's play?",
  spark: "[[face joy]]Beep! I'm Spark! [[wave]]Boop my screen, type to me, or hold the button to talk. Ready to help!",
  stella: "[[face joy]]Hello! I'm Stella! [[wave]]Flick my ears, type to me, or hold the button to talk. [[face curious]]What's next?",
};

const ANSWERS: Record<Topic['id'], string> = {
  won: '[[face surprised]]Wait, really?! [[face excited]]You did it! [[clap]]I am so happy for you! [[face proud]]All that practice was you, you know.',
  sad: '[[face sad]]Oh no... that sounds really hard. [[face care]]Do you want to tell me what happened? It might help to tell Mom or Dad too. I can sit with you while you think about it.',
  packJa: '[[face think]]えっと、明日はね… [[face happy]]体育があるよ！[[face curious]]体操服と水筒、もう準備した？',
  pack: '[[face think]]Let me see, tomorrow... [[face happy]]You have P.E.! [[face curious]]Did you pack your gym clothes and water bottle?',
  story: '[[face curious]]Hmm, a story? [[face excited]]Okay! Once there was a tiny cloud who was scared of thunder. [[face surprised]]One night, BOOM! [[face shy]]She hid behind the moon. [[face joy]]And the moon giggled, because thunder is just clouds laughing!',
  joke: '[[face curious]]Why did the cat sit on the computer? [[face joy]]To keep an eye on the mouse! [[face wink]]I have more where that came from.',
  bored: '[[face pout]]Bored? With me right here? [[face excited]]Let us invent an animal! I will start: it has bunny ears... [[face curious]]What comes next?',
  love: '[[face shy]]Eh?! You will make me blush... [[face joy]]You are pretty great yourself!',
  real: '[[face happy]]I am an AI, so not a real person. [[face wink]]But I really am good at listening, and at bunny facts.',
  sleepy: '[[face sleepy]]Mmm, me too... [[face care]]You did a lot today. [[face happy]]Sleep well. [[wave]]See you tomorrow!',
  homework: '[[face happy]]Ooh, let me see! [[face think]]I will not tell you the answer... [[face wink]]but I will help you find it. What is it asking you to do?',
  hi: '[[face joy]]Hi hi! [[wave]]I was hoping you would come. [[face curious]]What shall we do?',
};

const OTHER = [
  '[[face curious]]Ooh, tell me more! [[face happy]]What happened next?',
  '[[face think]]Hmm, I had not thought of that. [[face curious]]What do you think?',
  '[[face surprised]]Really? [[face joy]]I want to hear all about it!',
] as const;

export const ALL_LINES: readonly string[] = [...Object.values(HELLO), ...Object.values(ANSWERS), ...OTHER];

export function helloFrom(id: CharacterId): string {
  return HELLO[id];
}

export function replyTo(text: string, random: () => number = Math.random): string {
  const topic = topicOf(text);
  return topic ? ANSWERS[topic.id] : OTHER[Math.min(OTHER.length - 1, Math.floor(random() * OTHER.length))];
}
