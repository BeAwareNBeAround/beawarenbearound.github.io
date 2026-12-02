import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MedicationPhoto from './MedicationPhoto';

vi.mock('../../services/medicationPhotos', () => ({
  getMedicationPhoto: vi.fn(),
}));

import { getMedicationPhoto } from '../../services/medicationPhotos';

describe('MedicationPhoto', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:mock-photo-url');
    URL.revokeObjectURL = vi.fn();
    getMedicationPhoto.mockReset();
  });

  afterEach(() => {
    cleanup();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('renders the selected SVG icon and color when no photoId is provided', () => {
    const { container } = render(
      <MedicationPhoto photoId={null} icon="liquid-bottle" iconColor="yellow" alt="Epidiolex" size="md" />,
    );
    const svg = container.querySelector('svg[data-med-icon="liquid-bottle"]');
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute('data-med-color', 'yellow');
    // Icons should not render a zoom lightbox button
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('falls back to the default capsule icon when neither photoId nor icon is set', () => {
    const { container } = render(<MedicationPhoto photoId={null} alt="Keppra" />);
    const svg = container.querySelector('svg[data-med-icon="capsule"]');
    expect(svg).toBeInTheDocument();
  });

  it('shows uploaded photo (with zoom button) over icon when photoId loads', async () => {
    getMedicationPhoto.mockResolvedValue({
      id: 'photo-1',
      blob: new Blob(['img'], { type: 'image/webp' }),
    });

    const { container } = render(
      <MedicationPhoto photoId="photo-1" icon="round-pill" iconColor="pink" alt="Lamictal" size="sm" />,
    );

    const zoomBtn = await screen.findByRole('button', { name: /Lamictal/i });
    expect(zoomBtn).toBeInTheDocument();
    expect(container.querySelector('img')).toHaveAttribute('src', 'blob:mock-photo-url');
    expect(container.querySelector('svg[data-med-icon]')).not.toBeInTheDocument();
  });
});
