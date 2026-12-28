import { describe, expect, it } from 'vitest';
import {
  buildAssetFilename,
  buildImageMarkdown,
  isRelativeLocalImageSrc,
  isSupportedImageFile,
} from './assets';

describe('assets helpers', () => {
  it('辨識支援的圖片副檔名與 MIME type', () => {
    expect(isSupportedImageFile('shot.png', '')).toBe(true);
    expect(isSupportedImageFile('clipboard', 'image/jpeg')).toBe(true);
    expect(isSupportedImageFile('doc.pdf', 'application/pdf')).toBe(false);
    expect(isSupportedImageFile('evil.svg', 'image/svg+xml')).toBe(false);
  });

  it('產生安全的 assets 檔名並移除路徑穿越與特殊字元', () => {
    const d = new Date(2026, 11, 28, 21, 22, 33, 7);
    expect(buildAssetFilename('../../My Shot!!.PNG', '', d)).toBe(
      '20261228-212233-007-my-shot.png',
    );
    expect(buildAssetFilename('', 'image/webp', d)).toBe(
      '20261228-212233-007-image.webp',
    );
  });

  it('同秒內不同毫秒的同名圖片會產生不同檔名', () => {
    const first = buildAssetFilename('shot.png', '', new Date(1000));
    expect(buildAssetFilename('shot.png', '', new Date(1001))).not.toBe(first);
  });

  it('正確判斷是否為相對本機圖片路徑', () => {
    expect(isRelativeLocalImageSrc('assets/a.png')).toBe(true);
    expect(isRelativeLocalImageSrc('./assets/shot.jpg')).toBe(true);
    expect(isRelativeLocalImageSrc('https://example.com/a.png')).toBe(false);
    expect(isRelativeLocalImageSrc('data:image/png;base64,abc')).toBe(false);
    expect(isRelativeLocalImageSrc('../secret.png')).toBe(false);
  });

  it('組出乾淨的 Markdown 圖片語法', () => {
    expect(buildImageMarkdown('截圖 [1]', 'assets/x.png')).toBe(
      '![截圖 1](assets/x.png)',
    );
  });
});
