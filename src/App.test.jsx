import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { I18nProvider } from '@lingui/react';
import App from './App';
import { activateLocale, i18n } from './i18n/setup';

// zh-HK guide copy from the compiled catalogs; used to address the playlist
// rows (row accessible name = label + instruction).
const INSTRUCTIONS_ZH_HK = [
  '保持鎮定，記錄抽搐開始及持續的時間。',
  '觀察並保護患者。移開附近危險物品，用軟物墊著患者頭部。',
  '將患者輕輕翻側，保持呼吸道暢通。切勿強行將任何物品塞入患者口中。',
  '尋求協助。陪伴患者直至清醒，若發作超過五分鐘請召喚救護車。',
];

function stubCounter(initialTotal = 12544) {
  let total = initialTotal;
  const requests = [];
  const stub = vi.fn(async (input, init = {}) => {
    const url = String(input);
    expect(url).toMatch(/^https:\/\/epilepsy\.org\.hk\/counter\//);
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : null;
    requests.push({ url, method, body });
    if (method === 'POST' && body && body.action === 'click') {
      total += 1;
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: 'success', metrics: { total_views: total, unique_views: total } }),
    };
  });
  vi.stubGlobal('fetch', stub);
  return { requests };
}

function renderApp(locale = 'zh-HK', Wrapper) {
  window.history.replaceState(null, '', '/');
  const counter = stubCounter();
  activateLocale(locale);
  const app = <I18nProvider i18n={i18n}><App /></I18nProvider>;
  return { counter, ...render(Wrapper ? <Wrapper>{app}</Wrapper> : app) };
}

// Media lifecycle events must run inside act() so React state settles before
// assertions; the hook's Audio element is the single MockAudio instance.
const audio = () => window.MockAudioInstances.at(-1);
const emit = (instance, type) => act(() => { instance.emit(type); });
const settle = (thunk) => act(async () => { thunk(); });

const UPPER_BUTTON_NAMES = {
  守: '守 守候計時',
  望: '望 望清環境',
  相: '相 相助側臥',
  助: '助 適時求助',
  C: 'C Calmly',
  A: 'A Area',
  R: 'R Roll',
  E: 'E Emergency',
};
const upperButton = (key) => screen.getByRole('button', { name: UPPER_BUTTON_NAMES[key] ?? key, exact: true });
const playlistRow = (index) => screen.getByRole('button', { name: `${['守', '望', '相', '助'][index]} ${INSTRUCTIONS_ZH_HK[index]}` });
// Locale-independent row access for after-locale-switch checks.
const playlistRowEl = (index) => document.querySelector(`.playlist-row-${index + 1}`);
const rowBadge = (index) => playlistRowEl(index).querySelector('.playlist-playing-badge');
const clickPosts = (counter) => counter.requests.filter((request) => request.method === 'POST' && request.body && request.body.action === 'click');

test('renders localized 4-button subtitles while keeping guide tiles single-character', () => {
  renderApp();

  const readButtons = () => Array.from(document.querySelectorAll('.grid .btn-toy')).map((btn) => ({
    char: btn.querySelector('.btn-toy-char')?.textContent,
    sub: btn.querySelector('.btn-toy-sub')?.textContent,
  }));
  const readTiles = () => Array.from(document.querySelectorAll('.playlist-tile')).map((tile) => tile.textContent);

  expect(readButtons()).toEqual([
    { char: '守', sub: '守候計時' },
    { char: '望', sub: '望清環境' },
    { char: '相', sub: '相助側臥' },
    { char: '助', sub: '適時求助' },
  ]);
  expect(readTiles()).toEqual(['守', '望', '相', '助']);

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: '简体' }));
  expect(readButtons()).toEqual([
    { char: '守', sub: '守候计时' },
    { char: '望', sub: '观察环境' },
    { char: '相', sub: '护头侧卧' },
    { char: '助', sub: '及时求助' },
  ]);
  expect(readTiles()).toEqual(['守', '望', '相', '助']);

  fireEvent.click(screen.getByRole('button', { name: '语言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'EN' }));
  expect(readButtons()).toEqual([
    { char: 'C', sub: 'Calmly' },
    { char: 'A', sub: 'Area' },
    { char: 'R', sub: 'Roll' },
    { char: 'E', sub: 'Emergency' },
  ]);
  expect(readTiles()).toEqual(['C', 'A', 'R', 'E']);
});

test('renders the application heading', () => {
  renderApp();

  expect(screen.getByRole('heading', { name: "Be Aware n' Be Around" })).toBeInTheDocument();
});

test('renders the AppHeader brand title in each locale and navigates Home without sending extra counter events', () => {
  const { counter } = renderApp();

  const header = document.querySelector('.app-header');
  expect(header).not.toBeNull();
  const homeLink = screen.getByRole('link', { name: /腦癎錦囊/ });
  expect(homeLink).toHaveAttribute('href', './');
  expect(homeLink).not.toHaveAttribute('target');
  expect(screen.queryByText('Epilepsy Foundation of Hong Kong')).not.toBeInTheDocument();

  const requestsBeforeHomeClick = counter.requests.length;
  fireEvent.click(homeLink);
  expect(counter.requests).toHaveLength(requestsBeforeHomeClick);

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: '简体' }));
  expect(screen.getByRole('link', { name: /癫痫锦囊/ })).toHaveAttribute('href', './');

  fireEvent.click(screen.getByRole('button', { name: '语言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'EN' }));
  expect(screen.getByRole('link', { name: /EFHK Epilepsy Toolkit/ })).toHaveAttribute('href', './');
});

test('places the playlist guide before the video container', () => {
  renderApp();

  const guide = document.querySelector('.instruction-box');
  const playlistCard = document.querySelector('.playlist-card');
  const youtubeContainer = document.querySelector('.youtube-container');

  expect(guide).not.toBeNull();
  expect(playlistCard).not.toBeNull();
  expect(youtubeContainer).not.toBeNull();
  expect(
    guide.compareDocumentPosition(youtubeContainer) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test('renders the secondary subtitle line in each locale', () => {
  renderApp();

  expect(screen.getByText('處理急性腦癇發作的口訣')).toBeInTheDocument();
  expect(screen.getByText('點按下面 4 個按鍵了解口訣')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: '简体' }));
  expect(screen.getByText('点按下面 4 个按键了解口诀')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '语言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'EN' }));
  expect(screen.getByText('Tap the 4 buttons below to learn the steps')).toBeInTheDocument();
});

test('keeps the language menu closed by default', () => {
  renderApp();

  expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '語言' })).toHaveAttribute('aria-expanded', 'false');
});

test('opens the language menu from the globe toggle', () => {
  renderApp();

  fireEvent.click(screen.getByRole('button', { name: '語言' }));

  expect(screen.getByRole('menuitem', { name: '繁體' })).toBeInTheDocument();
  expect(screen.getByRole('menuitem', { name: '简体' })).toBeInTheDocument();
  expect(screen.getByRole('menuitem', { name: 'EN' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '語言' })).toHaveAttribute('aria-expanded', 'true');
});

test('switches the language and closes the menu when a menu item is selected', async () => {
  renderApp();

  expect(await screen.findByText('點擊次數')).toHaveClass('counter-label');

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: '简体' }));
  expect(await screen.findByText('点击次数')).toHaveClass('counter-label');

  fireEvent.click(screen.getByRole('button', { name: '语言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'EN' }));

  expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
  expect(await screen.findByText('Clicks')).toHaveClass('counter-label');
  expect(screen.getByRole('button', { name: 'Language' })).toHaveAttribute('aria-expanded', 'false');
});

test('closes the language menu on Escape', () => {
  renderApp();

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.keyDown(document, { key: 'Escape' });

  expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '語言' })).toHaveAttribute('aria-expanded', 'false');
});

test('closes the language menu on a pointerdown outside the menu', () => {
  renderApp();

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.pointerDown(document.body);

  expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '語言' })).toHaveAttribute('aria-expanded', 'false');
});

test('closes the language menu when the globe toggle is clicked again', () => {
  renderApp();

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  expect(screen.getByRole('menuitem', { name: 'EN' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '語言' }));

  expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '語言' })).toHaveAttribute('aria-expanded', 'false');
});

test('keeps the language menu open on a pointerdown inside the menu', () => {
  renderApp();

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.pointerDown(screen.getByRole('menuitem', { name: 'EN' }));

  expect(screen.getByRole('menuitem', { name: 'EN' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '語言' })).toHaveAttribute('aria-expanded', 'true');
});

test('marks the active locale in the language menu', () => {
  renderApp();

  fireEvent.click(screen.getByRole('button', { name: '語言' }));

  expect(screen.getByRole('menuitem', { name: '繁體' })).toHaveAttribute('aria-current', 'true');
  expect(screen.getByRole('menuitem', { name: '简体' })).not.toHaveAttribute('aria-current');
  expect(screen.getByRole('menuitem', { name: 'EN' })).not.toHaveAttribute('aria-current');
});

test('switches the visible action labels to English', async () => {
  const { counter } = renderApp();

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'EN' }));

  expect(await screen.findByText('Clicks')).toBeInTheDocument();
  expect(await screen.findByText('12,544')).toBeInTheDocument();
  expect(counter.requests.some((request) => request.method === 'GET' && request.url.includes('action=click'))).toBe(true);
  expect(screen.getByRole('link', { name: '🔗 Learn more about Epilepsy Foundation HK' })).toBeInTheDocument();
});

test('switches the setup, guidance, FAQ, and footer content between languages across sub-views', async () => {
  renderApp();

  function openGuideSubView(summary, expectedPath) {
    fireEvent.click(screen.getByRole('button', { name: summary }));
    expect(window.location.pathname).toBe(expectedPath);
    expect(screen.getByRole('heading', { level: 1, name: summary })).toBeInTheDocument();
    return document.querySelector('.guide-subview-card');
  }

  async function closeGuideSubView(backLabel) {
    fireEvent.click(screen.getByRole('button', { name: backLabel }));
    await waitFor(() => expect(window.location.pathname).toBe('/'));
  }

  expect(screen.getByText('保持鎮定，記錄抽搐開始及持續的時間。')).toBeInTheDocument();
  const setupCard = openGuideSubView('📲 安裝及使用指南', '/guide/setup');
  expect(within(setupCard).getByRole('heading', { name: '如何安裝至手機' })).toBeInTheDocument();
  await closeGuideSubView('← 返回');

  const whatIsCard = openGuideSubView('💡 什麼是「守、望、相、助」', '/guide/what-is');
  expect(within(whatIsCard).getByRole('heading', { name: "什麼是「Be Aware n' Be Around」推廣活動？" })).toBeInTheDocument();
  expect(within(whatIsCard).getByText(/由香港腦癇基金會推動的公眾教育計劃/)).toBeInTheDocument();
  expect(within(whatIsCard).getByRole('heading', { name: '發作背後的科學原理' })).toBeInTheDocument();
  expect(within(whatIsCard).getByText(/連續發作：/)).toBeInTheDocument();
  expect(within(whatIsCard).getByText(/為何要將患者翻側（復原臥式）：/)).toBeInTheDocument();
  await closeGuideSubView('← 返回');

  const faqCard = openGuideSubView('❓ 常見問題 (FAQ)', '/guide/faq');
  expect(within(faqCard).getByRole('heading', { name: 'Q1: 為什麼教育模式沒有聲音？' })).toBeInTheDocument();
  expect(within(faqCard).getByRole('heading', { name: 'Q2: 如何確保離線時也能使用？' })).toBeInTheDocument();
  expect(within(faqCard).getByRole('heading', { name: 'Q3: 為什麼點擊次數沒有立即更新？' })).toBeInTheDocument();
  expect(within(faqCard).getByText('計數器顯示所有用戶按過應用程式動作按鍵的總次數。')).toBeInTheDocument();
  await closeGuideSubView('← 返回');
  expect(screen.getByRole('link', { name: '🔗 了解更多 Epilepsy Foundation HK' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'EN' }));

  // The EN row instruction is now rich text (<strong> + text), so assert the
  // row subtree text instead of a single getByText text node.
  expect(document.querySelector('.playlist-row-1')).toHaveTextContent('Calmly Stay: Keep calm, stay close by, and time the seizure.');
  expect(document.querySelector('.slogan-chars')).toHaveTextContent('C A R E');
  const subtitleEl = document.querySelector('.subtitle-primary');
  // textContent concatenates across <br>, so this pins wording, casing and
  // order; the br check pins that the line break actually renders.
  expect(subtitleEl.textContent).toBe('Seizure First Aid GuideHow to C. A. R. E. during a seizure');
  expect(subtitleEl.querySelector('br')).not.toBeNull();

  const englishSetupCard = openGuideSubView('📲 Setup & Guide', '/guide/setup');
  expect(within(englishSetupCard).getByRole('heading', { name: 'How to Install' })).toBeInTheDocument();
  await closeGuideSubView('← Back');

  const englishWhatIsCard = openGuideSubView("💡 What is Be Aware n' Be Around?", '/guide/what-is');
  expect(within(englishWhatIsCard).getByRole('heading', { name: 'What is the "Be Aware n\' Be Around" Campaign?' })).toBeInTheDocument();
  expect(within(englishWhatIsCard).getByText(/public education initiative by the Epilepsy Foundation of Hong Kong/)).toBeInTheDocument();
  expect(within(englishWhatIsCard).getByRole('heading', { name: 'The Science Behind the Seizure' })).toBeInTheDocument();
  expect(within(englishWhatIsCard).getByText(/Repeated seizures:/)).toBeInTheDocument();
  expect(within(englishWhatIsCard).getByText(/Why we roll them onto their side:/)).toBeInTheDocument();
  await closeGuideSubView('← Back');

  const englishFaqCard = openGuideSubView('❓ Frequently Asked Questions (FAQ)', '/guide/faq');
  expect(within(englishFaqCard).getByRole('heading', { name: 'Q1: Why is there no sound in Education Mode?' })).toBeInTheDocument();
  expect(within(englishFaqCard).getByRole('heading', { name: 'Q2: Can I use the app offline?' })).toBeInTheDocument();
  expect(within(englishFaqCard).getByRole('heading', { name: 'Q3: How does the counter work?' })).toBeInTheDocument();
  expect(within(englishFaqCard).getByText("The counter shows the total number of times the app's action buttons have been clicked, across all users.")).toBeInTheDocument();
  await closeGuideSubView('← Back');
  expect(screen.getByRole('link', { name: '🔗 Learn more about Epilepsy Foundation HK' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Language' }));
  fireEvent.click(screen.getByRole('menuitem', { name: '简体' }));

  const zhCnWhatIsCard = openGuideSubView('💡 什么是「守、望、相、助」', '/guide/what-is');
  expect(within(zhCnWhatIsCard).getByRole('heading', { name: "什么是“Be Aware n' Be Around”公众教育活动？" })).toBeInTheDocument();
  expect(within(zhCnWhatIsCard).getByText(/由香港脑痫基金会发起的公众教育计划/)).toBeInTheDocument();
  expect(within(zhCnWhatIsCard).getByRole('heading', { name: '癫痫发作背后的科学原理' })).toBeInTheDocument();
  expect(within(zhCnWhatIsCard).getByText(/连续发作：/)).toBeInTheDocument();
  await closeGuideSubView('← 返回');
});

test('does not describe the unreachable toy mode in the setup or FAQ sub-views', async () => {
  renderApp();

  fireEvent.click(screen.getByRole('button', { name: '📲 安裝及使用指南' }));
  const setupCard = document.querySelector('.guide-subview-card');
  expect(within(setupCard).queryByText('玩具模式 (錄音/播放):')).not.toBeInTheDocument();
  expect(within(setupCard).queryByText('開啟錄音模式後，點擊任何顏色按鍵錄製聲音（最長60秒），關閉後點擊按鍵即可播放。')).not.toBeInTheDocument();
  expect(within(setupCard).getByText('點擊顏色按鍵，手機會播放該步驟的急救指示。')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '← 返回' }));
  await waitFor(() => expect(window.location.pathname).toBe('/'));

  fireEvent.click(screen.getByRole('button', { name: '❓ 常見問題 (FAQ)' }));
  const faqCard = document.querySelector('.guide-subview-card');
  expect(within(faqCard).queryByRole('heading', { name: 'Q2: 玩具模式錄音失敗怎麼辦？' })).not.toBeInTheDocument();
  expect(within(faqCard).queryByText('錄音功能需要麥克風權限。請允許瀏覽器存取麥克風，並確保裝置未處於靜音模式。')).not.toBeInTheDocument();
  expect(within(faqCard).getByRole('heading', { name: 'Q1: 為什麼教育模式沒有聲音？' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '← 返回' }));
  await waitFor(() => expect(window.location.pathname).toBe('/'));
});

test('replaces the static guide paragraphs with the four-row playlist under the retained heading', () => {
  renderApp();

  expect(screen.getByRole('heading', { name: '守望相助 急救指南' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '守望相助 急救指南' })).toHaveClass('youtube-label');
  expect(document.querySelector('.instruction-box').firstElementChild).toBe(screen.getByRole('heading', { name: '守望相助 急救指南' }));
  expect(document.querySelectorAll('.instruction-box > p')).toHaveLength(0);
  for (let index = 0; index < 4; index += 1) {
    expect(playlistRow(index)).toBeInTheDocument();
  }
});

test('renders each English guide row step name in bold', () => {
  renderApp();

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'EN' }));

  const stepNames = ['Calmly Stay', 'Area Clear', 'Roll to Side', 'Emergency Help'];
  for (let index = 0; index < 4; index += 1) {
    const strong = document.querySelector(`.playlist-row-${index + 1} strong`);
    expect(strong).not.toBeNull();
    expect(strong).toHaveTextContent(stepNames[index]);
  }
  // The row accessible name is still label + full instruction text.
  for (let index = 0; index < 4; index += 1) {
    expect(playlistRowEl(index)).toHaveAccessibleName(
      expect.stringContaining(`${['C', 'A', 'R', 'E'][index]} ${stepNames[index]}: `),
    );
  }
  // Pin the exact sentence copy (casing included): jest-dom string
  // matching is case-insensitive, so use textContent toContain. Port #17
  // lowercases "help"/"call" in the step-4 sentence.
  const stepSentences = [
    'Calmly Stay: Keep calm, stay close by, and time the seizure.',
    'Area Clear: Move away dangerous objects and put something soft under their head.',
    'Roll to Side: Gently roll them onto their side. Never put anything in their mouth.',
    'Emergency Help: Seek help and call 999 if it lasts over 5 minutes or if they are injured.',
  ];
  for (let index = 0; index < 4; index += 1) {
    expect(playlistRowEl(index).textContent).toContain(stepSentences[index]);
  }
});

test('shows a localized, non-live loading spinner in the attached guide title instead of player loading text', () => {
  renderApp('en');

  fireEvent.click(upperButton('C'));

  const spinner = screen.getByRole('img', { name: 'Loading…' });
  expect(spinner).toHaveClass('guide-title-loading', 'is-loading');
  expect(spinner).not.toHaveAttribute('role', 'status');
  expect(document.querySelector('.playlist-error-overlay')).toBeNull();

  emit(audio(), 'playing');
  expect(document.querySelector('.guide-title-playing')).toHaveClass('is-playing');
  expect(document.querySelector('.guide-title-playing')).toHaveAttribute('aria-hidden', 'true');
  expect(spinner).toHaveAttribute('aria-hidden', 'true');

  emit(audio(), 'error');
  expect(spinner).toHaveAttribute('aria-hidden', 'true');
  expect(document.querySelector('.guide-title-playing')).not.toHaveClass('is-playing');
  expect(document.querySelector('.playlist-error-overlay')).toHaveTextContent('Playback failed. Press play to try again.');
});

test('an upper button click selects its recording, sends exactly one counter event, and highlights only after playback actually starts', async () => {
  const { counter } = renderApp();

  fireEvent.click(upperButton('守'));

  // The request is loading: no playing highlight or redundant .status element.
  expect(document.querySelector('.status')).toBeNull();
  expect(audio().src).toBe('/resources/track1-zh-HK.mp3');
  expect(upperButton('守')).not.toHaveClass('playing');
  expect(rowBadge(0)).toBeNull();

  emit(audio(), 'playing');

  expect(upperButton('守')).toHaveClass('playing');
  expect(rowBadge(0)).toBeNull();
  expect(playlistRow(0)).toHaveAttribute('aria-pressed', 'true');
  expect(await screen.findByText('12,545')).toBeInTheDocument();
  expect(clickPosts(counter)).toHaveLength(1);
  expect(clickPosts(counter)[0].body.action_target).toBe('1');
});

test('clicking a currently playing upper button toggles pause instead of restarting and sends no extra counter click', () => {
  const { counter } = renderApp();

  fireEvent.click(upperButton('守'));
  emit(audio(), 'playing');
  expect(upperButton('守')).toHaveClass('playing');
  expect(clickPosts(counter)).toHaveLength(1);

  const pauseCallsBefore = audio().pause.mock.calls.length;
  fireEvent.click(upperButton('守'));

  expect(audio().pause).toHaveBeenCalledTimes(pauseCallsBefore + 1);
  expect(upperButton('守')).not.toHaveClass('playing');
  expect(upperButton('守')).toHaveAttribute('aria-pressed', 'false');
  expect(playlistRow(0)).toHaveAttribute('aria-pressed', 'true');
  expect(clickPosts(counter)).toHaveLength(1);
});

test('a playlist row click selects its recording, sends exactly one counter event, and highlights the matching upper button while playing', async () => {
  const { counter } = renderApp();

  fireEvent.click(playlistRow(2));

  expect(audio().src).toBe('/resources/track3-zh-HK.mp3');
  expect(upperButton('相')).not.toHaveClass('playing');

  emit(audio(), 'playing');

  expect(upperButton('相')).toHaveClass('playing');
  expect(rowBadge(2)).toBeNull();
  expect(await screen.findByText('12,545')).toBeInTheDocument();
  expect(clickPosts(counter)).toHaveLength(1);
  expect(clickPosts(counter)[0].body.action_target).toBe('3');
});

test('selecting a second track pauses the first, keeps a single player, and moves both highlights', () => {
  renderApp();

  fireEvent.click(upperButton('守'));
  emit(audio(), 'playing');
  expect(upperButton('守')).toHaveClass('playing');
  const firstAudio = audio();
  const pauseCallsBefore = firstAudio.pause.mock.calls.length;

  fireEvent.click(playlistRow(1));

  expect(firstAudio.pause).toHaveBeenCalledTimes(pauseCallsBefore + 1);
  expect(window.MockAudioInstances).toHaveLength(1);
  expect(firstAudio.src).toBe('/resources/track2-zh-HK.mp3');
  expect(upperButton('守')).not.toHaveClass('playing');
  expect(rowBadge(0)).toBeNull();
  expect(upperButton('望')).not.toHaveClass('playing');

  emit(firstAudio, 'playing');

  expect(upperButton('望')).toHaveClass('playing');
  expect(rowBadge(1)).toBeNull();
  expect(rowBadge(0)).toBeNull();
});

test('pause and end clear both playing highlights while the playlist selection remains', () => {
  renderApp();

  fireEvent.click(upperButton('守'));
  emit(audio(), 'playing');
  expect(upperButton('守')).toHaveClass('playing');

  fireEvent.click(screen.getByRole('button', { name: '暫停' }));

  expect(upperButton('守')).not.toHaveClass('playing');
  expect(rowBadge(0)).toBeNull();
  expect(playlistRow(0)).toHaveAttribute('aria-pressed', 'true');

  // Restart, then let the track end with repeat off.
  fireEvent.click(upperButton('守'));
  emit(audio(), 'playing');
  expect(upperButton('守')).toHaveClass('playing');

  emit(audio(), 'ended');

  expect(upperButton('守')).not.toHaveClass('playing');
  expect(rowBadge(0)).toBeNull();
  expect(playlistRow(0)).toHaveAttribute('aria-pressed', 'true');
});

test('an upper action button reports pressed only while its own recording is playing', () => {
  renderApp();

  // Idle: nothing pressed.
  expect(upperButton('守')).toHaveAttribute('aria-pressed', 'false');

  // Loading: selected but playback has not started, so still not pressed.
  fireEvent.click(upperButton('守'));
  expect(upperButton('守')).toHaveAttribute('aria-pressed', 'false');

  emit(audio(), 'playing');
  expect(upperButton('守')).toHaveAttribute('aria-pressed', 'true');
  expect(upperButton('望')).toHaveAttribute('aria-pressed', 'false');

  // Paused: the upper button follows playback, while the row keeps its
  // selection semantics.
  fireEvent.click(screen.getByRole('button', { name: '暫停' }));
  expect(upperButton('守')).toHaveAttribute('aria-pressed', 'false');
  expect(playlistRow(0)).toHaveAttribute('aria-pressed', 'true');
});

test('loading and failed playback show localized title spinner and playlist error overlay', async () => {
  const { counter } = renderApp();

  fireEvent.click(playlistRow(0));

  expect(document.querySelector('.status')).toBeNull();
  expect(document.querySelector('.guide-title-loading')).toHaveClass('is-loading');

  await settle(() => audio().rejectPlay(new Error('blocked')));

  expect(screen.getByText('播放失敗，請按播放重試。')).toBeInTheDocument();
  expect(upperButton('守')).not.toHaveClass('playing');
  expect(rowBadge(0)).toBeNull();
  // A failed play still counts its initiating click exactly once.
  expect(clickPosts(counter)).toHaveLength(1);
});

test('loading and error indicators are localized in English', async () => {
  renderApp();

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'EN' }));

  fireEvent.click(upperButton('R'));

  expect(document.querySelector('.guide-title-loading')).toHaveAttribute('aria-label', 'Loading…');

  await settle(() => audio().rejectPlay(new Error('blocked')));

  expect(screen.getByText('Playback failed. Press play to try again.')).toBeInTheDocument();
});

test('repeat all advances from an upper-button selection and repeat one restarts a row selection, without extra counter events', async () => {
  const { counter } = renderApp();

  fireEvent.click(screen.getByRole('button', { name: /播放設定/ }));
  fireEvent.click(screen.getByRole('button', { name: '循環播放全部' }));
  fireEvent.click(screen.getByRole('button', { name: /播放設定/ }));

  fireEvent.click(upperButton('助'));
  emit(audio(), 'playing');
  expect(upperButton('助')).toHaveClass('playing');

  emit(audio(), 'ended');

  expect(audio().src).toBe('/resources/track1-zh-HK.mp3');
  expect(upperButton('助')).not.toHaveClass('playing');
  emit(audio(), 'playing');
  expect(upperButton('守')).toHaveClass('playing');
  expect(playlistRow(0)).toHaveAttribute('aria-pressed', 'true');

  fireEvent.click(screen.getByRole('button', { name: /播放設定/ }));
  fireEvent.click(screen.getByRole('button', { name: '循環播放單段' }));

  fireEvent.click(playlistRow(1));
  emit(audio(), 'playing');

  emit(audio(), 'ended');

  expect(audio().src).toBe('/resources/track2-zh-HK.mp3');
  expect(playlistRow(1)).toHaveAttribute('aria-pressed', 'true');
  emit(audio(), 'playing');
  expect(upperButton('望')).toHaveClass('playing');

  // Only the two counted selections sent click events; advancement and repeat did not.
  expect(clickPosts(counter)).toHaveLength(2);
  expect(clickPosts(counter).map((request) => request.body.action_target)).toEqual(['4', '2']);
});

test('switching language stops playback, keeps the selection, and the next play uses the new locale recording', () => {
  renderApp();

  fireEvent.click(upperButton('望'));
  emit(audio(), 'playing');
  expect(upperButton('望')).toHaveClass('playing');

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'EN' }));

  expect(audio().pause).toHaveBeenCalled();
  expect(upperButton('A')).not.toHaveClass('playing');
  expect(rowBadge(1)).toBeNull();
  expect(playlistRowEl(1)).toHaveAttribute('aria-pressed', 'true');

  fireEvent.click(screen.getByRole('button', { name: 'Play' }));

  expect(audio().src).toBe('/resources/track2-en.mp3');
});

test('StrictMode does not duplicate click requests or media elements', async () => {
  const { counter } = renderApp('zh-HK', StrictMode);

  fireEvent.click(upperButton('守'));
  emit(audio(), 'playing');

  expect(window.MockAudioInstances).toHaveLength(1);
  expect(upperButton('守')).toHaveClass('playing');
  expect(await screen.findByText('12,545')).toBeInTheDocument();
  expect(clickPosts(counter)).toHaveLength(1);
});

test('transport controls, settings, seeking, and Play from initial idle send no counter click events', () => {
  const { counter } = renderApp();

  // Play with no selection starts track 1 without a click event.
  fireEvent.click(screen.getByRole('button', { name: '播放' }));
  emit(audio(), 'playing');
  expect(audio().src).toBe('/resources/track1-zh-HK.mp3');

  fireEvent.click(screen.getByRole('button', { name: '暫停' }));
  fireEvent.click(screen.getByRole('button', { name: '播放' }));
  emit(audio(), 'playing');
  expect(audio().src).toBe('/resources/track1-zh-HK.mp3');

  act(() => { audio().duration = 30; audio().emit('durationchange'); });
  fireEvent.change(screen.getByRole('slider', { name: '播放位置' }), { target: { value: '5' } });
  expect(screen.getByRole('slider', { name: '播放位置' })).toHaveValue('5');

  fireEvent.click(screen.getByRole('button', { name: /播放設定/ }));
  fireEvent.click(screen.getByRole('button', { name: '不重複' }));
  fireEvent.click(screen.getByRole('button', { name: '速度 1.25×' }));

  expect(clickPosts(counter)).toHaveLength(0);
});

test('renders the English audio source and playing highlight on upper button click', () => {
  renderApp();

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'EN' }));

  fireEvent.click(upperButton('C'));

  emit(audio(), 'playing');

  expect(audio().src).toBe('/resources/track1-en.mp3');
  expect(document.querySelector('.status')).toBeNull();
  expect(upperButton('C')).toHaveClass('playing');
});
