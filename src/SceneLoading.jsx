import React, { useEffect, useState } from 'react';
import { useProgress } from '@react-three/drei';

export default function SceneLoading({ ready, image, t = key => key }) {
  // Three's loading manager counts real completed resource items (not a timer).
  const progress = useProgress(state => state.active ? state.progress : null);
  const [shown, setShown] = useState(!ready);
  const [peak, setPeak] = useState(0);

  useEffect(() => {
    if (!ready) {
      // Avoid flashing the overlay for an already cached outfit/scene.
      const show = setTimeout(() => setShown(true), 120);
      return () => clearTimeout(show);
    }
    const hide = setTimeout(() => {
      setShown(false);
      setPeak(0);
    }, 190);
    return () => clearTimeout(hide);
  }, [ready]);

  useEffect(() => {
    if (ready || progress === null) return;
    const measured = Number.isFinite(progress) ? Math.min(96, Math.round(progress * .96)) : 0;
    setPeak(old => Math.max(old, measured));
  }, [progress, ready]);

  if (!shown) return null;
  const percent = ready ? 100 : peak;
  return <div className={'scene-loader'+(ready?' scene-loader-done':'')} data-scene-loading>
    {image&&<img className="scene-startup-portrait" src={image} alt=""/>}
    <div className="scene-load-art" aria-hidden="true"><i /><i /><i /><i /></div>
    <span className="scene-load-kicker"><span /> {t('тихо вдома').toUpperCase()}</span>
    <h2>{t('Готуємо кімнату')}</h2>
    <p>{t(percent === 100 ? 'Усе готово' : 'Завантажуємо 3D-сцену')}</p>
    <div className="scene-load-meter">
      <progress max={100} value={percent} aria-label={t('Завантаження 3D-сцени')} />
      <span aria-hidden="true">{percent}%</span>
    </div>
  </div>;
}
