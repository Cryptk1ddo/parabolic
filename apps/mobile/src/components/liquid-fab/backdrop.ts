import { useCallback, useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Platform, type View } from 'react-native';
import { FilterMode, makeImageFromView, MipmapMode, Skia, TileMode, type SkImage } from '@shopify/react-native-skia';

const SCALE = 0.25;

/** Snapshot → quarter size → one blur pass → plain image. Runs once per press, never per frame. */
const bake = (img: SkImage, w: number, h: number): SkImage | null => {
  const W = Math.round(w * SCALE), H = Math.round(h * SCALE);
  const surface = Skia.Surface.MakeOffscreen(W, H);
  if (!surface) return null;
  const c = surface.getCanvas(), p = Skia.Paint();
  p.setImageFilter(Skia.ImageFilter.MakeBlur(16 * SCALE, 16 * SCALE, TileMode.Clamp, null));
  c.drawImageRectOptions(img, Skia.XYWHRect(0, 0, img.width(), img.height()), Skia.XYWHRect(0, 0, W, H), FilterMode.Linear, MipmapMode.None, p);
  // `paper.color.bg` at 42%
  c.drawColor(Skia.Color('rgba(2,4,8,0.42)'));
  surface.flush();
  const out = surface.makeImageSnapshot().makeNonTextureImage();
  surface.dispose();
  return out;
};

export function useBakedBackdrop(ref: RefObject<ComponentRef<typeof View> | null>, w: number, h: number) {
  const [image, setImage] = useState<SkImage | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const capture = useCallback(async () => {
    if (Platform.OS === 'web') return;
    setImage(null); // an old page must never flash
    if (busy.current) return;
    busy.current = true;
    try {
      const shot = await makeImageFromView(ref as never);
      if (shot) {
        if (alive.current) setImage(bake(shot, w, h));
        shot.dispose();
      }
    } catch {
      // Fall back to the plain dark scrim
    } finally {
      busy.current = false;
    }
  }, [ref, w, h]);
  return { image, capture };
}
