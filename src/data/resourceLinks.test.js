import { expect, test } from 'vitest';
import { getResourceLinks, MORE_LINKS_URL, SOCIAL_MEDIA_LINKS } from './resourceLinks';

test.each([
  [
    'zh-HK',
    {
      website: 'https://epilepsy.org.hk/',
      events: 'https://epilepsy.org.hk/category/%e6%9c%80%e6%96%b0%e6%b6%88%e6%81%af%e5%8f%8a%e6%b4%bb%e5%8b%95/',
      about: 'https://epilepsy.org.hk/%e4%bd%bf%e5%91%bd%e8%88%87%e9%a1%98%e6%99%af/',
      donate: 'https://epilepsy.org.hk/donation/',
      contact: 'https://epilepsy.org.hk/%e8%81%af%e7%b5%a1%e6%88%91%e5%80%91/',
      moreLinks: MORE_LINKS_URL,
    },
  ],
  [
    'zh-CN',
    {
      website: 'https://epilepsy.org.hk/zh-hans/%e9%a6%96%e9%a0%81/',
      events: 'https://epilepsy.org.hk/zh-hans/category/%e6%9c%80%e6%96%b0%e6%b6%88%e6%81%af-zh-hans/',
      about: 'https://epilepsy.org.hk/zh-hans/%e4%bd%bf%e5%91%bd%e4%b8%8e%e6%84%bf%e6%99%af/',
      donate: 'https://epilepsy.org.hk/zh-hans/%e6%8d%90%e6%ac%be-2/',
      contact: 'https://epilepsy.org.hk/zh-hans/%e8%81%94%e7%bb%9c%e6%88%91%e4%bb%ac/',
      moreLinks: MORE_LINKS_URL,
    },
  ],
  [
    'en',
    {
      website: 'https://epilepsy.org.hk/en/home-2/',
      events: 'https://epilepsy.org.hk/en/category/whats-new/',
      about: 'https://epilepsy.org.hk/en/about-efhk/',
      donate: 'https://epilepsy.org.hk/en/donate/',
      contact: 'https://epilepsy.org.hk/en/contact-us/',
      moreLinks: MORE_LINKS_URL,
    },
  ],
])('returns locale-specific EFHK URLs for %s', (locale, expected) => {
  expect(getResourceLinks(locale)).toEqual(expected);
});

test('falls back to zh-HK URLs for unknown or missing locales', () => {
  expect(getResourceLinks('fr')).toEqual(getResourceLinks('zh-HK'));
  expect(getResourceLinks(undefined)).toEqual(getResourceLinks('zh-HK'));
});

test('exposes official EFHK Facebook and Instagram links', () => {
  expect(SOCIAL_MEDIA_LINKS).toEqual([
    { id: 'facebook', label: 'Facebook', href: 'https://www.facebook.com/EFHK.org' },
    { id: 'instagram', label: 'Instagram', href: 'https://instagram.com/efhkorg' },
  ]);
});
