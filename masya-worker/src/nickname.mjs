// Match complete words/phrases and common inflections. Do not ban raw substrings in names.
const russian = [
  'сука', 'суки', 'сукой', 'сучка', 'сучки', 'блять', 'блядь', 'бля', 'блядина', 'блядота',
  'пизда', 'пизды', 'пиздец', 'пиздюк', 'пиздобол', 'пиздеть', 'пиздабол',
  'хуй', 'хуя', 'хуем', 'хуесос', 'хуила', 'хуйло', 'хер', 'нахуй', 'похуй', 'залупа', 'залупы',
  'ебать', 'ёбать', 'заебал', 'заебала', 'еблан', 'ебло', 'ебанат', 'ебанутый', 'ебаная',
  'ёбнутый', 'уёбок', 'уебок', 'ебучий', 'долбоёб', 'долбоеб', 'далбаеб', 'долбоёбы',
  'мудак', 'мудаки', 'мудаком', 'мудила', 'гандон', 'гондон', 'ублюдок', 'ублюдки',
  'чмо', 'чмошник', 'шлюха', 'шлюхи', 'потаскуха', 'проститутка', 'тварь', 'мразь', 'дебил', 'дебилка',
  'даун', 'даунёнок', 'кретин', 'идиот', 'идиотка', 'урод', 'уродина', 'выродок', 'мудозвон',
  'пидор', 'пидоры', 'пидорас', 'пидарас', 'пидр', 'пидорасы', 'пидрила', 'педик', 'педики', 'педераст',
  'чурка', 'чурки', 'чурбан', 'хач', 'хачи', 'хачик', 'хохол', 'хохлы', 'москаль', 'москали', 'москаляка',
  'жид', 'жиды', 'жидовка', 'ниггер', 'нигга', 'черножопый', 'черножопая', 'черномазый',
  'узкоглазый', 'узкоглазая', 'бандеровская свинья', 'тупая сука',
];
const english = [
  'fuck', 'fucks', 'fucking', 'fucken', 'fucker', 'fuckers', 'fucked', 'fuck off', 'fuck you', 'fuckhead',
  'mother fucker', 'motherfucking', 'dickhead', 'dickheads', 'asshole', 'arsehole', 'assholes',
  'shit', 'shitty', 'shithead', 'bullshit', 'bitch', 'bitches', 'bastard', 'bastards', 'dumbass',
  'cunt', 'cunts', 'slut', 'sluts', 'whore', 'whores', 'cock sucker', 'son of a bitch',
  'nigger', 'niggers', 'nigga', 'niggas', 'niggah', 'fag', 'fags', 'faggot', 'faggots', 'dyke',
  'retard', 'retards', 'retarded', 'tranny', 'trannies', 'kike', 'kikes', 'chink', 'chinks',
  'spic', 'spics', 'raghead', 'wetback', 'gook', 'sand nigger', 'white power', 'heil hitler',
];
const phonetic = {
  а:'a', б:'b', в:'v', г:'g', д:'d', е:'e', ё:'e', ж:'zh', з:'z', и:'i', й:'i', к:'k', л:'l', м:'m',
  н:'n', о:'o', п:'p', р:'r', с:'s', т:'t', у:'u', ф:'f', х:'kh', ц:'ts', ч:'ch', ш:'sh', щ:'shch',
  ъ:'', ы:'y', ь:'', э:'e', ю:'yu', я:'ya', і:'i', ј:'j', ѕ:'s', ӏ:'l',
};
const visuallyLatin = Object.fromEntries([...('авсенкортухіјѕӏ')].map((letter, i) => [letter, 'abcehkoptyxijsl'[i]]));
const visuallyCyrillic = Object.fromEntries(Object.entries(visuallyLatin).map(([a,b]) => [b,a]));
const mixedCyrillic = { ...visuallyCyrillic, u:'и', n:'п' };
const digits = { 0:'o', 1:'i', 2:'z', 3:'e', 4:'a', 5:'s', 6:'b', 7:'t', 8:'b', 9:'g' };
const russianDigits = { ...digits, 3:'z' };

function map(word, replacements) {
  return [...word].map(char => replacements[char] ?? char).join('');
}
function forms(word) {
  const clean = word.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}0-9]/gu, '');
  const folded = map(clean, digits);
  const variants = [map(folded, phonetic), map(map(folded, visuallyLatin), phonetic)];
  if (/\p{Script=Cyrillic}/u.test(clean)) {
    variants.push(map(map(folded, visuallyCyrillic), phonetic));
    if (/[a-z0-9]/.test(clean)) variants.push(map(map(map(clean, russianDigits), mixedCyrillic), phonetic));
  }
  return variants;
}
const transliterated = [
  'huy','xuy','hui','xui','huj','xuj','xyu','huysos','huesos','nahuy','nahui','nahuj',
  'blyat','bljat','bliat','blyad','bljad','blyadina','mudila','moudak','pidaras','pidoras','pidorass',
  'yebat','yeblan','zaebal','dolboyob','dolbojob','dolbaeb','dolbayob','uyobok','uyebok',
  'pizdec','pizdets','pizdun','pizdyuk','chmoshnik','sucka','syka','gandon','gondon',
  'fuk','fack','fuq','fuking','phuck','fck','btch','sh1t','nigerz','nigaz',
];
const blockedWords = new Set([...russian, ...english, ...transliterated].flatMap(forms));
const reserved = new Set(['erovuk','еровук','admin','administrator','moderator','админ','администратор',
  'модератор','support','official','поддержка','официальный','владелец'].flatMap(forms));
const ads = new Set(['реклама','промокод','скидка','купить','продам','продажа','продам аккаунт','подпишись',
  'пиши в тг','пиши в лс','пиши в телеграм','скидки','оптом','донат мне','закажи',
  'promo','promo code','buy now','for sale','sale','advertising','advert','subscribe','dm me',
  'discord invite','telegram channel','whatsapp me'].flatMap(forms));
const contact = new RegExp(
  String.raw`https?\s*[:/]|:\/\/|www[.\s_-]|@|\p{L}[\p{L}0-9-]*\.(?:[a-z]{2,}|рф|рус|москва|дети|онлайн|xn--[a-z0-9-]+)(?:$|[^\p{L}0-9])|(?:^|[^\p{L}])(?:discord[.\s_-]*(?:gg|com)|t[.\s_-]+me|telegram[.\s_-]+(?:me|org)|wa[.\s_-]+me)(?:$|[^\p{L}])`, 'iu');
const spelledDomain = /(?:^|[^\p{L}0-9])[\p{L}0-9-]+[ _-]+(?:dot|точка)[ _-]+[\p{L}]{2,}(?:$|[^\p{L}])/iu;
const contactHandle = /^(?:telegram|телеграм|discord|дискорд|whatsapp|ватсап|viber|вайбер|tg|тг)[ _-]+[\p{L}0-9]/iu;
const tokenPattern = /[\p{L}0-9]+/gu;
const invisible = /[\p{C}\p{Default_Ignorable_Code_Point}]/u;
const allowed = /^(?:[0-9 _-]|(?=\p{L})[\p{Script=Latin}\p{Script=Cyrillic}])$/u;

export const nicknameMessages = Object.freeze({
  nickname: 'Ник должен содержать от 2 до 24 символов. Можно использовать кириллицу, латиницу, цифры, пробелы, дефисы и подчёркивания.',
  nickname_invisible: 'Убери невидимые символы из ника.',
  nickname_contact: 'Убери ссылки, рекламу и контакты из ника.',
  nickname_language: 'Выбери ник без оскорблений и дискриминационных выражений.',
  nickname_reserved: 'Этот ник зарезервирован. Выбери другой.',
});

function policy(word) {
  // A numeric suffix or a decorative x wrapper must not mask a complete forbidden word.
  for (const candidate of new Set([word, word.replace(/^\d+|\d+$/g, '')])) {
    if (candidate === '4mo' || candidate === '4мo' || candidate === '4мо') return 'nickname_language';
    for (const form of forms(candidate)) {
      const decorated = form.replace(/^x+|x+$/g, '');
      const staff = decorated.replace(/l/g, 'i');
      const staffCore = decorated.replace(/^(?:real|official|iam|mr|the)|(?:team|staff|official|real)$/g, '');
      if (reserved.has(form) || reserved.has(decorated) || reserved.has(staff) ||
          reserved.has(staffCore) || reserved.has(staffCore.replace(/l/g, 'i'))) return 'nickname_reserved';
      if (blockedWords.has(form) || blockedWords.has(decorated)) return 'nickname_language';
      if (ads.has(form) || /^(?:(?:discord(?:gg|com|invite)|telegram(?:me|org|channel))\w*|tme|wame|(?:gmail|yandex|outlook|hotmail|protonmail)com|mailru)$/.test(form)) {
        return 'nickname_contact';
      }
    }
  }
  return null;
}

export function moderateNickname(value) {
  if (typeof value !== 'string' || value.length > 128) return { error: 'nickname' };
  if (invisible.test(value)) return { error: 'nickname_invisible' };
  const display = value.normalize('NFC').trim().replace(/ +/g, ' ');
  if (contact.test(display) || spelledDomain.test(display) || contactHandle.test(display) ||
      /(?:[0-9][ _-]?){7}/.test(display)) return { error: 'nickname_contact' };
  if ([...display].length < 2 || [...display].length > 24 ||
      [...value.normalize('NFC')].some(char => !allowed.test(char)) || !/[\p{L}0-9]/u.test(display)) return { error: 'nickname' };

  const words = display.toLowerCase().match(tokenPattern);
  // Check contiguous runs of complete fragments, e.g. "п и д о р" and "fu_ck".
  for (let start = 0; start < words.length; start++) {
    let candidate = '';
    for (let end = start; end < words.length; end++) {
      candidate += words[end];
      const error = policy(candidate);
      if (error) return { error };
    }
  }
  return { nickname: display };
}
