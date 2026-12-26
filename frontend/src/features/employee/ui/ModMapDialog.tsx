"use client";

import { ExternalLink, MapPinned, X } from "lucide-react";
import type { ModWorkspaceModel } from "./use-mod-workspace";

export function ModMapDialog({ panel }: { panel: ModWorkspaceModel }) {
  const { applyMapCoordinates, mapCoordsError, mapCoordinates, mapDraft, mapOpen, mapUrl, setMapDraft, setMapOpen } = panel;
  return (
    <>
  {mapOpen ? <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#01070d]/82 p-3 backdrop-blur-md sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setMapOpen(false); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="osm-heading" className="relative w-full max-w-5xl overflow-hidden rounded-2xl border border-emerald-200/30 bg-[#04131b]/95 shadow-[0_0_80px_rgba(78,245,207,.17)]">
      <div className="flex items-center justify-between gap-4 border-b border-emerald-200/15 px-4 py-3 sm:px-6"><div><p className="flex items-center gap-2 text-[9px] font-bold tracking-[.19em] text-emerald-100/70"><MapPinned size={13} /> HOLOGRAPHIC MAP WIDGET · OPENSTREETMAP</p><h2 id="osm-heading" className="mt-1 font-display text-xl font-bold text-white">Location-linked workflow view</h2></div><button type="button" onClick={() => setMapOpen(false)} className="grid size-9 place-items-center rounded-lg border border-emerald-200/20 text-emerald-100/80 hover:bg-emerald-200/10" aria-label="Close map"><X size={16} /></button></div>
      <div className="grid md:grid-cols-[minmax(0,1fr)_260px]">
        <div className="relative min-h-[300px] border-b border-emerald-200/10 bg-[#03101a] md:min-h-[480px] md:border-b-0 md:border-r"><iframe key={mapUrl} src={mapUrl} title="OpenStreetMap coordinate map" referrerPolicy="no-referrer" loading="lazy" className="absolute inset-0 h-full w-full border-0 opacity-90" /><div className="pointer-events-none absolute inset-0 border-[10px] border-emerald-200/10 shadow-[inset_0_0_40px_rgba(60,255,218,.12)]" /><div className="pointer-events-none absolute left-4 top-4 rounded-lg border border-emerald-100/25 bg-[#03131c]/85 px-3 py-2 text-[9px] tracking-wider text-emerald-100/80 backdrop-blur">COORDINATE PIN · {mapCoordinates.latitude.toFixed(4)}, {mapCoordinates.longitude.toFixed(4)}</div></div>
        <div className="p-4 sm:p-5"><p className="text-[9px] tracking-[.18em] text-emerald-100/55">MAP LOCATION</p><p className="mt-2 text-[12px] font-bold text-white">{mapCoordinates.label}</p><p className="mt-2 text-[9px] leading-relaxed text-cyan-100/45">Current AI telemetry has no location fields. These coordinates are illustrative or manually entered, not inferred from process data.</p>
          <div className="mt-4 grid grid-cols-2 gap-2"><label className="text-[9px] text-cyan-100/55">LATITUDE<input type="number" step="0.0001" value={mapDraft.latitude} onChange={(event) => setMapDraft((current) => ({ ...current, latitude: event.target.value }))} className="mt-1 w-full rounded-lg border border-emerald-100/15 bg-[#020b13] px-2 py-2 text-[10px] text-white" /></label><label className="text-[9px] text-cyan-100/55">LONGITUDE<input type="number" step="0.0001" value={mapDraft.longitude} onChange={(event) => setMapDraft((current) => ({ ...current, longitude: event.target.value }))} className="mt-1 w-full rounded-lg border border-emerald-100/15 bg-[#020b13] px-2 py-2 text-[10px] text-white" /></label></div>
          {mapCoordsError ? <p role="alert" className="mt-2 text-[9px] text-amber-200">{mapCoordsError}</p> : null}<button type="button" onClick={applyMapCoordinates} className="mt-3 w-full rounded-lg border border-emerald-200/25 bg-emerald-200/[.07] px-3 py-2 text-[9px] font-bold tracking-wider text-emerald-50 hover:bg-emerald-200/[.13]">PROJECT COORDINATES</button>
          <a href={`https://www.openstreetmap.org/?mlat=${mapCoordinates.latitude}&mlon=${mapCoordinates.longitude}#map=12/${mapCoordinates.latitude}/${mapCoordinates.longitude}`} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-[9px] text-cyan-100/55 hover:text-cyan-50">Open full map <ExternalLink size={11} /></a><p className="mt-4 text-[8px] leading-relaxed text-cyan-100/35">Map data © OpenStreetMap contributors · tiles load directly in the browser.</p>
        </div>
      </div>
    </section>
  </div> : null}
    </>
  );
}
