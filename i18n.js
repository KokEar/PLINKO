// English / Khmer language switch. Translates text nodes + placeholder/title/aria-label by exact English match,
// and re-translates anything the game writes later (MutationObserver).
(() => {
const KM = {
'BALANCE':'សមតុល្យ','+ Deposit':'+ ដាក់ប្រាក់','Deposit':'ដាក់ប្រាក់','Withdraw':'ដកប្រាក់','History':'ប្រវត្តិ',
'Account settings':'ការកំណត់គណនី','Manual':'ដោយដៃ','Auto':'ស្វ័យប្រវត្តិ','BET AMOUNT':'ចំនួនភ្នាល់','Active balls:':'បាល់កំពុងលេង៖',
'Max':'អតិបរមា','Clear':'សម្អាត','Clear bet':'សម្អាតការភ្នាល់','RISK LEVEL':'កម្រិតហានិភ័យ','Max:':'អតិបរមា៖','Low':'ទាប','Medium':'មធ្យម','High':'ខ្ពស់',
'ROWS':'ជួរ','Speed':'ល្បឿន','Chill':'យឺត','Normal':'ធម្មតា','Turbo':'លឿន','DROP BALL':'ទម្លាក់បាល់','START AUTO':'ចាប់ផ្តើមស្វ័យប្រវត្តិ','STOP AUTO':'បញ្ឈប់ស្វ័យប្រវត្តិ',
'SESSION STATS':'ស្ថិតិវគ្គលេង','Reset stats':'កំណត់ស្ថិតិឡើងវិញ','TOTAL DROPS':'ចំនួនទម្លាក់សរុប','PROFIT / LOSS':'ចំណេញ / ខាត','BEST HIT':'ជោគជ័យល្អបំផុត',
'HOW TO PLAY PLINKO':'របៀបលេង PLINKO','Set your bet':'កំណត់ការភ្នាល់របស់អ្នក','with the amount box, ½ / 2x / Max, or the quick chips.':'ដោយប្រើប្រអប់ចំនួន ½ / 2x / អតិបរមា ឬប៊ូតុងរហ័ស។',
'Pick a risk level.':'ជ្រើសរើសកម្រិតហានិភ័យ។','Low pays steadier, High has huge edge buckets but a very low centre.':'ទាបឲ្យលទ្ធផលស្ថិរភាព ខ្ពស់មានរន្ធគែមធំៗ ប៉ុន្តែកណ្តាលទាបខ្លាំង។',
'Choose rows':'ជ្រើសរើសជួរ','(8, 12 or 16). More rows means a wider spread and bigger top multipliers.':'(៨, ១២ ឬ ១៦)។ ជួរកាន់តែច្រើន ការបែងចែកកាន់តែទូលាយ និងមេគុណកំពូលកាន់តែធំ។',
'Drop the ball':'ទម្លាក់បាល់','(or press':'(ឬចុច','). It bounces off the pegs and lands in a bucket.':') វាលោតតាមដែកគោល ហើយធ្លាក់ចូលរន្ធមួយ។',
'Outcome = bits of':'លទ្ធផល = ប៊ីតនៃ','. They seed a deterministic physics simulation (drop position and micro-scatter), so every ball can be re-simulated exactly.':'។ វាបង្កើតការក្លែងធ្វើរូបវិទ្យាដែលអាចទាយទុកបាន (ទីតាំងទម្លាក់ និងការខ្ចាត់ខ្ចាយតិចតួច) ដូច្នេះបាល់នីមួយៗអាចក្លែងធ្វើឡើងវិញបានយ៉ាងត្រឹមត្រូវ។',
"Payout = bet × the bucket's multiplier.":'ប្រាក់ទទួល = ការភ្នាល់ × មេគុណរន្ធ។','Below 1× loses part of your bet; above 1× wins.':'ក្រោម 1× បាត់បង់ផ្នែកខ្លះនៃការភ្នាល់ លើស 1× ឈ្នះ។',
'Use':'ប្រើ','to keep dropping until you press Stop. Balls can overlap, so you can drop several at once. This is play money only.':'ដើម្បីទម្លាក់បន្តរហូតដល់អ្នកចុចបញ្ឈប់។ បាល់អាចត្រួតគ្នា អ្នកអាចទម្លាក់ច្រើនក្នុងពេលតែមួយ។ នេះគឺជាលុយលេងប៉ុណ្ណោះ។',
'RECENT':'ថ្មីៗ','DROP ZONE':'តំបន់ទម្លាក់','Sound':'សំឡេង','Toggle sound':'បើក/បិទសំឡេង','BET HISTORY':'ប្រវត្តិភ្នាល់',
'Bet':'ភ្នាល់','Setup':'ការកំណត់','Multiplier':'មេគុណ','Payout':'ប្រាក់ទទួល','Net':'សុទ្ធ','No drops yet — hit':'មិនទាន់មានការទម្លាក់ទេ — ចុច','Drop ball':'ទម្លាក់បាល់',
'🏆 Top 10 biggest hits':'🏆 ១០ ជោគជ័យធំបំផុត','World':'ពិភពលោក','Yours':'របស់អ្នក','The biggest multipliers landed on this device, with the odds of that hit on that setting.':'មេគុណធំបំផុតដែលធ្លាក់លើឧបករណ៍នេះ ជាមួយនឹងឱកាសនៃការទទួលបាននោះ។',
'Player':'អ្នកលេង','Hit':'លទ្ធផល','When':'ពេលវេលា','No hits yet — drop a ball.':'មិនទាន់មានលទ្ធផលទេ — ទម្លាក់បាល់។',
'Close':'បិទ','Your game,':'ហ្គេមរបស់អ្នក',' saved & secure.':'រក្សាទុកដោយសុវត្ថិភាព។','saved & secure.':'រក្សាទុកដោយសុវត្ថិភាព។',
'Sign in to keep your balance, stats and settings every time you play.':'ចូលគណនីដើម្បីរក្សាសមតុល្យ ស្ថិតិ និងការកំណត់របស់អ្នករាល់ពេលលេង។',
'Balance saved to your account':'សមតុល្យត្រូវបានរក្សាទុកក្នុងគណនី','Separate stats & history':'ស្ថិតិ និងប្រវត្តិដាច់ដោយឡែក','Provably fair, seeded physics':'យុត្តិធម៌អាចផ្ទៀងផ្ទាត់បាន',
'Signed in · saved on this device':'បានចូលគណនី · រក្សាទុកលើឧបករណ៍នេះ','Available balance':'សមតុល្យដែលមាន','Demo':'សាកល្បង','Total drops':'ទម្លាក់សរុប','Profit / loss':'ចំណេញ / ខាត',
'New password':'ពាក្យសម្ងាត់ថ្មី','At least 6 characters':'យ៉ាងតិច ៦ តួអក្សរ','Save password':'រក្សាទុកពាក្យសម្ងាត់','Change password':'ប្តូរពាក្យសម្ងាត់','Log out':'ចាកចេញ','Delete account':'លុបគណនី',
'Welcome back':'សូមស្វាគមន៍ត្រឡប់មកវិញ','Create your account':'បង្កើតគណនីរបស់អ្នក','Log in or create an account to continue.':'ចូល ឬបង្កើតគណនីដើម្បីបន្ត។','Log in':'ចូលគណនី','Create account':'បង្កើតគណនី',
'Username':'ឈ្មោះអ្នកប្រើ','your_username':'ឈ្មោះអ្នកប្រើរបស់អ្នក','Password':'ពាក្យសម្ងាត់','Enter your password':'បញ្ចូលពាក្យសម្ងាត់','Show password':'បង្ហាញពាក្យសម្ងាត់','Confirm password':'បញ្ជាក់ពាក្យសម្ងាត់','Re-enter your password':'បញ្ចូលពាក្យសម្ងាត់ម្តងទៀត',
'Continue as guest':'បន្តជាភ្ញៀវ',"Demo accounts are stored only in this browser. Passwords are salted and hashed, but there is no server, so don't reuse a real password.":'គណនីសាកល្បងរក្សាទុកតែក្នុងកម្មវិធីរុករកនេះប៉ុណ្ណោះ។ ពាក្យសម្ងាត់ត្រូវបានអ៊ិនគ្រីប ប៉ុន្តែគ្មានម៉ាស៊ីនមេទេ ដូច្នេះកុំប្រើពាក្យសម្ងាត់ពិតរបស់អ្នក។',
'GUEST MODE':'របៀបភ្ញៀវ','Log in to play with real money.':'ចូលគណនីដើម្បីលេងជាមួយលុយពិត។',"You're playing with demo money. Create a free account to save your progress and unlock real-money play.":'អ្នកកំពុងលេងជាមួយលុយសាកល្បង។ បង្កើតគណនីឥតគិតថ្លៃដើម្បីរក្សាទុកវឌ្ឍនភាព និងលេងជាមួយលុយពិត។',
'Balance & stats saved to your account':'សមតុល្យ និងស្ថិតិត្រូវបានរក្សាទុកក្នុងគណនី','Deposit and withdraw securely':'ដាក់ និងដកប្រាក់ដោយសុវត្ថិភាព','Create free account':'បង្កើតគណនីឥតគិតថ្លៃ','I already have an account ·':'ខ្ញុំមានគណនីរួចហើយ ·',
'Choose your bank to continue.':'ជ្រើសរើសធនាគាររបស់អ្នកដើម្បីបន្ត។','Choose the bank to withdraw to.':'ជ្រើសរើសធនាគារដើម្បីដកប្រាក់។','Change':'ប្តូរ','Back':'ត្រឡប់ក្រោយ','Continue':'បន្ត',
'Account number':'លេខគណនី','e.g. 000 123 456':'ឧ. 000 123 456','Account name':'ឈ្មោះគណនី','Name on your account':'ឈ្មោះលើគណនីរបស់អ្នក','Amount':'ចំនួនទឹកប្រាក់','Withdraw amount':'ចំនួនទឹកប្រាក់ដក',
'📷 Upload photo':'📷 ដាក់បន្ថែមរូបថត','📷 Upload payment photo':'📷 ផ្ទុកឡើងរូបថតការទូទាត់','Please upload your payment photo':'សូមផ្ទុកឡើងរូបថតការទូទាត់របស់អ្នក',
'Agent account number':'លេខគណនីភ្នាក់ងារ','Copy':'ចម្លង','Copied':'បានចម្លង','Expires in':'ផុតកំណត់ក្នុង','Pay':'បង់','Time expired':'អស់ម៉ោង','Get new number':'យកលេខថ្មី',
'Transfer to this':'ផ្ទេរទៅលេខគណនី','account number, then tap “I’ve paid”. Demo only — no real payment is made.':'នេះ បន្ទាប់មកចុច «ខ្ញុំបានបង់» ។ សាកល្បងប៉ុណ្ណោះ — គ្មានការបង់ប្រាក់ពិតទេ។',
"I've paid":'ខ្ញុំបានបង់ប្រាក់','Upload a photo of your payment first.':'សូមផ្ទុកឡើងរូបថតការទូទាត់របស់អ្នកជាមុនសិន។','Enter the account name.':'សូមបញ្ចូលឈ្មោះគណនី។','Upload a photo.':'សូមផ្ទុកឡើងរូបថត។',
'Enter a valid account number.':'សូមបញ្ចូលលេខគណនីឱ្យត្រឹមត្រូវ។','No transactions yet.':'មិនទាន់មានប្រតិបត្តិការទេ។','Clear history':'សម្អាតប្រវត្តិ','Click again to confirm':'ចុចម្តងទៀតដើម្បីបញ្ជាក់',
'Bet amount':'ចំនួនភ្នាល់','Set how much to wager per ball':'កំណត់ចំនួនភ្នាល់ក្នុងមួយបាល់','Confirm bet':'បញ្ជាក់ការភ្នាល់','Balance':'សមតុល្យ','Not enough balance':'សមតុល្យមិនគ្រប់គ្រាន់',
'Provably fair':'យុត្តិធម៌អាចផ្ទៀងផ្ទាត់បាន','Server seed (hashed)':'គ្រាប់ពូជម៉ាស៊ីនមេ (hash)','Client seed':'គ្រាប់ពូជអ្នកប្រើ','Next nonce':'Nonce បន្ទាប់','Reveal & rotate seed':'បង្ហាញ និងផ្លាស់ប្តូរគ្រាប់ពូជ',
'Wait for the balls in play to land first.':'សូមរង់ចាំបាល់ដែលកំពុងលេងធ្លាក់មុនសិន។','Accounts need a secure context (use localhost or https).':'គណនីត្រូវការបរិយាកាសសុវត្ថិភាព (ប្រើ localhost ឬ https)។',
'Username: 3–20 letters, numbers or underscores.':'ឈ្មោះអ្នកប្រើ៖ ៣–២០ អក្សរ លេខ ឬសញ្ញាគូសក្រោម។','Password must be at least 6 characters.':'ពាក្យសម្ងាត់ត្រូវមានយ៉ាងតិច ៦ តួអក្សរ។','Passwords do not match.':'ពាក្យសម្ងាត់មិនត្រូវគ្នាទេ។',
'That username is taken.':'ឈ្មោះអ្នកប្រើនេះមានគេប្រើហើយ។','Wrong username or password.':'ឈ្មោះអ្នកប្រើ ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ។','Logged out. You are playing as Guest.':'បានចាកចេញ។ អ្នកកំពុងលេងជាភ្ញៀវ។','Password updated.':'បានធ្វើបច្ចុប្បន្នភាពពាក្យសម្ងាត់។',
'Guest':'ភ្ញៀវ','Language':'ភាសា','low':'ទាប','medium':'មធ្យម','high':'ខ្ពស់'
};
const RULES = [
 [/^(\d+) rows · (low|medium|high)$/, (m, n, r) => `${n} ជួរ · ${KM[r]}`],
 [/^Available: (.+)$/, (m, a) => `មាន៖ ${a}`],
 [/^Enter an amount of at least \$(\d+)\.$/, (m, a) => `សូមបញ្ចូលចំនួនយ៉ាងតិច $${a}។`],
 [/^Amount exceeds your balance \((.+)\)\.$/, (m, a) => `ចំនួនលើសសមតុល្យរបស់អ្នក (${a})។`],
 [/^Min (\$[\d.]+)$/, (m, a) => `អប្បបរមា ${a}`],
 [/^1 in (.+)$/, (m, a) => `១ ក្នុង ${a}`],
 [/^Signed in as (.+)$/, (m, a) => `បានចូលជា ${a}`],
 [/^Welcome back, (.+)!$/, (m, a) => `សូមស្វាគមន៍ត្រឡប់មកវិញ ${a}!`],
 [/^Welcome, (.+)! You start with (.+)\.$/, (m, a, b) => `សូមស្វាគមន៍ ${a}! អ្នកចាប់ផ្តើមជាមួយ ${b}។`],
 [/^Account "(.+)" deleted\.$/, (m, a) => `បានលុបគណនី "${a}"។`],
 [/^✔ (.+) \(tap to change\)$/, (m, a) => `✔ ${a} (ចុចដើម្បីប្តូរ)`],
];
const tr = s => {
  const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/); const k = m[2]; if (!k) return s;
  let v = KM[k];
  if (v === undefined) for (const [re, f] of RULES) { const x = k.match(re); if (x) { v = f(...x); break; } }
  return v === undefined ? s : m[1] + v + m[3];
};
let lang = 'en'; try { lang = localStorage.getItem('plinko_lang') || 'en'; } catch (e) {}
const tn = new WeakMap(), an = new WeakMap(); // original English per text node / per element attribute
const ATTRS = ['placeholder', 'title', 'aria-label'];
let busy = false;
function text(n) {
  const rec = tn.get(n), cur = n.nodeValue;
  if (rec && cur === rec.km) { if (lang === 'en') { n.nodeValue = rec.en; tn.delete(n); } return; }
  if (lang !== 'km') { return; }
  const km = tr(cur); if (km !== cur) { tn.set(n, { en: cur, km }); n.nodeValue = km; }
}
function attrs(el) {
  for (const a of ATTRS) {
    if (!el.hasAttribute(a)) continue;
    const cur = el.getAttribute(a); let rec = an.get(el) || {}; const r = rec[a];
    if (r && cur === r.km) { if (lang === 'en') { el.setAttribute(a, r.en); delete rec[a]; } continue; }
    if (lang !== 'km') continue;
    const km = tr(cur); if (km !== cur) { rec[a] = { en: cur, km }; an.set(el, rec); el.setAttribute(a, km); }
  }
}
function walk(root) {
  if (root.nodeType === 3) return text(root);
  if (root.nodeType !== 1) return;
  if (/^(SCRIPT|STYLE|CANVAS)$/.test(root.tagName)) return;
  attrs(root);
  for (const c of root.childNodes) walk(c);
}
const mo = new MutationObserver(ms => {
  if (busy) return; busy = true;
  for (const m of ms) {
    if (m.type === 'characterData') text(m.target);
    else if (m.type === 'attributes') attrs(m.target);
    else m.addedNodes.forEach(walk);
  }
  busy = false;
});
function apply(l) {
  lang = l; try { localStorage.setItem('plinko_lang', l); } catch (e) {}
  document.documentElement.lang = l === 'km' ? 'km' : 'en';
  document.documentElement.classList.toggle('km', l === 'km');
  busy = true; walk(document.body); busy = false;
  const b = document.getElementById('lang'); if (b) b.textContent = l === 'km' ? 'EN' : 'ខ្មែរ';
}
window.i18nTr = tr;
document.addEventListener('DOMContentLoaded', () => {
  const b = document.getElementById('lang');
  if (b) b.onclick = () => apply(lang === 'km' ? 'en' : 'km');
  mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  apply(lang);
});
})();
