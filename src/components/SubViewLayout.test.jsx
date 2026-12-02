import { fireEvent, render, screen, within } from '@testing-library/react';
import { I18nProvider } from '@lingui/react';
import { expect, test, vi } from 'vitest';
import { activateLocale, i18n } from '../i18n/setup';
import SubViewLayout from './SubViewLayout';

function renderSubView(props = {}, locale = 'zh-HK') {
  activateLocale(locale);
  return render(
    <I18nProvider i18n={i18n}>
      <SubViewLayout title="測試子頁" onBack={() => {}} {...props}>
        <p>Sub-view body</p>
      </SubViewLayout>
    </I18nProvider>,
  );
}

test('renders a full-width header outside .app-container with centered inner wrapper and heading', () => {
  const { container } = renderSubView({ containerId: 'appContainer' });

  const layout = container.querySelector('.subview-layout');
  const header = container.querySelector('header.subview-header.diary-subheader');
  const inner = header.querySelector('.subview-header-inner');
  const content = container.querySelector('.app-container');

  expect(layout).toContainElement(header);
  expect(layout).toContainElement(content);
  expect(content).not.toContainElement(header);
  expect(content).toHaveAttribute('id', 'appContainer');
  expect(inner).not.toBeNull();
  expect(within(inner).getByRole('heading', { level: 1, name: '測試子頁' })).toBeInTheDocument();
  expect(within(content).getByText('Sub-view body')).toBeInTheDocument();
});

test('renders localized default back button and calls onBack on click', () => {
  const onBack = vi.fn();
  renderSubView({ onBack }, 'zh-HK');

  const backBtn = screen.getByRole('button', { name: '← 返回' });
  expect(backBtn).toHaveAttribute('type', 'button');
  expect(backBtn).toHaveClass('subview-back-btn', 'back-btn');
  fireEvent.click(backBtn);
  expect(onBack).toHaveBeenCalledTimes(1);
});

test('uses English default back label in en locale and supports custom backLabel', () => {
  const { unmount } = renderSubView({}, 'en');
  expect(screen.getByRole('button', { name: '← Back' })).toBeInTheDocument();
  unmount();

  renderSubView({ backLabel: '← Cancel' }, 'en');
  expect(screen.getByRole('button', { name: '← Cancel' })).toBeInTheDocument();
});

test('renders optional action slot and keeps right grid slot present when omitted', () => {
  const onSave = vi.fn();
  const { container, unmount } = renderSubView({
    action: (
      <button type="button" className="subview-action-btn save-btn" onClick={onSave}>
        儲存
      </button>
    ),
  });

  const actionSlot = container.querySelector('.subview-header-action');
  expect(actionSlot).not.toBeNull();
  const saveBtn = within(actionSlot).getByRole('button', { name: '儲存' });
  fireEvent.click(saveBtn);
  expect(onSave).toHaveBeenCalledTimes(1);
  unmount();

  const { container: noActionContainer } = renderSubView();
  const emptySlot = noActionContainer.querySelector('.subview-header-action');
  expect(emptySlot).not.toBeNull();
  expect(emptySlot).toBeEmptyDOMElement();
});
