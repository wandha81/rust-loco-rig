"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { deleteMermaidDiagramAction, saveMermaidDiagram } from "@/features/visual-guide/server/actions";
import { GUIDE_DIAGRAMS } from "@/features/visual-guide/ui/diagrams";
import { type SavedMermaidDiagram } from "../domain/diagram-format";
import { MAX_SOURCE_BYTES, RENDER_DELAY_MS, unwrapMermaidSource, baseName } from "./visual-guide-helpers";

export interface VisualGuideViewProps {
  initialSaved: SavedMermaidDiagram[];
}

export type VisualGuideViewModel = ReturnType<typeof useVisualGuideView>;

/**
 * VisualGuideView state: chart source/title/caption, debounced
 * rendering, and save/delete of authored diagrams. Extracted verbatim
 * (slice 4at); JSX lives in the guide sections.
 */
export function useVisualGuideView({ initialSaved }: VisualGuideViewProps) {
  const first = GUIDE_DIAGRAMS[0];
  const [source, setSource] = useState(first.chart);
  const [rendered, setRendered] = useState(first.chart);
  const [title, setTitle] = useState(first.title);
  const [caption, setCaption] = useState(first.caption);
  const [selectedLibraryKey, setSelectedLibraryKey] = useState<string | null>(first.key);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [savedDiagrams, setSavedDiagrams] = useState(initialSaved);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Rendering Mermaid is comparatively expensive; debounce edits so typing stays smooth.
  useEffect(() => {
    const timer = window.setTimeout(() => setRendered(source), RENDER_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [source]);

  const loadLibraryChart = (key: string) => {
    const chart = GUIDE_DIAGRAMS.find((entry) => entry.key === key);
    if (!chart) return;
    setSource(chart.chart);
    setRendered(chart.chart);
    setTitle(chart.title);
    setCaption(chart.caption);
    setSelectedLibraryKey(key);
    setSavedId(null);
    setError(null);
    setStatus(`Loaded “${chart.title}” from the library.`);
  };

  const loadSavedDiagram = (diagram: SavedMermaidDiagram) => {
    setSource(diagram.source);
    setRendered(diagram.source);
    setTitle(diagram.title);
    setCaption(diagram.caption);
    setSelectedLibraryKey(null);
    setSavedId(diagram.id);
    setError(null);
    setStatus(`Loaded saved diagram “${diagram.title}”.`);
  };

  const applyText = (text: string, nextTitle: string, nextCaption: string, message: string) => {
    const cleaned = unwrapMermaidSource(text);
    if (!cleaned) {
      setError("That file or clipboard value is empty.");
      return;
    }
    setSource(cleaned);
    setRendered(cleaned);
    setTitle(nextTitle);
    setCaption(nextCaption);
    setSelectedLibraryKey(null);
    setSavedId(null);
    setError(null);
    setStatus(message);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_SOURCE_BYTES) {
      setError("That file is too large for the viewer. Use a Mermaid source under 400 KB.");
      return;
    }
    try {
      const text = await file.text();
      applyText(text, baseName(file.name), `Opened from ${file.name}.`, `Opened “${file.name}”.`);
    } catch {
      setError("The file could not be read. Choose a plain-text .mmd, .mermaid, .md or .txt file.");
    }
  };

  const pasteFromClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        throw new Error("Clipboard read is unavailable in this browser.");
      }
      const text = await navigator.clipboard.readText();
      applyText(text, "Pasted from clipboard", "Source read from the clipboard just now.", "Pasted the clipboard into the viewer.");
    } catch {
      setError("Clipboard access was refused. Focus the editor and paste with Ctrl+V (⌘V on macOS).");
    }
  };

  const resetToLibrary = () => {
    loadLibraryChart(first.key);
  };

  const downloadSource = () => {
    const blob = new Blob([source], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "chart"}.mmd`;
    anchor.click();
    URL.revokeObjectURL(url);
    setStatus("Downloaded the Mermaid source.");
  };

  const saveDiagram = () => {
    setError(null);
    setStatus(null);
    startSaving(async () => {
      const result = await saveMermaidDiagram({ id: savedId, title, caption, source });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSavedDiagrams((current) => [result.data, ...current.filter((diagram) => diagram.id !== result.data.id)]);
      setSavedId(result.data.id);
      setTitle(result.data.title);
      setCaption(result.data.caption);
      setSource(result.data.source);
      setRendered(result.data.source);
      setStatus(savedId ? "Saved the changes to your diagram." : "Saved the diagram to the workspace database.");
    });
  };

  const deleteSavedDiagram = () => {
    if (savedId === null) return;
    if (!window.confirm(`Delete “${title}”? The saved copy is removed from the visual guide.`)) return;
    setError(null);
    setStatus(null);
    startSaving(async () => {
      const result = await deleteMermaidDiagramAction(savedId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSavedDiagrams((current) => current.filter((diagram) => diagram.id !== savedId));
      setSavedId(null);
      setStatus("Deleted the saved diagram. The source stays in the editor.");
    });
  };

  return {
    source, setSource, rendered, setRendered, title, setTitle, caption, setCaption,
    selectedLibraryKey, setSelectedLibraryKey, savedId, setSavedId, savedDiagrams,
    setSavedDiagrams, status, setStatus, error, setError, saving, startSaving, first, fileRef,
    loadLibraryChart, loadSavedDiagram, applyText, handleFile, pasteFromClipboard,
    resetToLibrary, downloadSource, saveDiagram, deleteSavedDiagram, initialSaved,
  };
}
