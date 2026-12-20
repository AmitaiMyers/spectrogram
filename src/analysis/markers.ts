import type { Marker } from "../storage/recordings";

/** Adds a marker at `timeSec` and keeps the list in time order. */
export function addMarker(markers: Marker[], timeSec: number, id: string): Marker[] {
  if (!(timeSec >= 0)) throw new Error(`Invalid marker time ${timeSec}`);
  return [...markers, { id, timeSec, label: "" }].sort((a, b) => a.timeSec - b.timeSec);
}

export function relabelMarker(markers: Marker[], id: string, label: string): Marker[] {
  if (!markers.some((marker) => marker.id === id)) throw new Error(`Marker ${id} not found`);
  return markers.map((marker) => (marker.id === id ? { ...marker, label: label.trim() } : marker));
}

export function removeMarker(markers: Marker[], id: string): Marker[] {
  if (!markers.some((marker) => marker.id === id)) throw new Error(`Marker ${id} not found`);
  return markers.filter((marker) => marker.id !== id);
}

/** The text a marker shows: its label, or its number when it has none. */
export function markerTitle(markers: Marker[], marker: Marker): string {
  return marker.label !== "" ? marker.label : `Marker ${markers.indexOf(marker) + 1}`;
}
