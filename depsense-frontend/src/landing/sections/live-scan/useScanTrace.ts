import { useRef, useEffect, useState } from 'react';
import { scanEvents, type ScanEvent } from './scanEvents';

/** Custom hook driving the oscilloscope waveform canvas and periodic drift spikes. */
export function useScanTrace() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [activeAlert, setActiveAlert] = useState<ScanEvent | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId: number;
    const bufLength = 260;
    const buffer = new Array(bufLength).fill(0);

    let spikeTimer = 0;
    let eventIndex = 0;
    let isSpiking = false;
    let spikePhase = 0;

    function render() {
      if (!canvas || !ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // Advance noise buffer
      buffer.shift();

      spikeTimer++;
      if (spikeTimer > 380 && !isSpiking) {
        isSpiking = true;
        spikePhase = 0;
        spikeTimer = 0;
        const currentEvent = scanEvents[eventIndex % scanEvents.length];
        setActiveAlert(currentEvent);
        eventIndex++;
        setTimeout(() => setActiveAlert(null), 3600);
      }

      if (isSpiking) {
        spikePhase++;
        const val = Math.sin(spikePhase * 0.4) * Math.exp(-spikePhase * 0.08) * 32;
        buffer.push(val);
        if (spikePhase > 40) isSpiking = false;
      } else {
        // Flat ambient noise
        buffer.push((Math.random() - 0.5) * 3);
      }

      // Draw Waveform Line
      ctx.beginPath();
      const midY = height / 2;
      const stepX = width / (bufLength - 1);

      for (let i = 0; i < bufLength; i++) {
        const x = i * stepX;
        const y = midY - buffer[i];
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      ctx.strokeStyle = activeAlert ? '#D8341B' : '#1F5A3A';
      ctx.lineWidth = activeAlert ? 2 : 1.5;
      ctx.stroke();

      ctx.restore();
      animId = requestAnimationFrame(render);
    }

    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
    };
  }, []);

  return { canvasRef, activeAlert };
}
