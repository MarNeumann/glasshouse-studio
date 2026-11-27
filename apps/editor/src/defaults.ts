import { EXAMPLES, type Example, type GlassDesign } from '@glasshouse/core';
import { fileToDataUrl } from './reference.ts';

/** A fresh design from an example, with its reference photo attached (when the asset can be loaded). */
export async function designFromExample(ex: Example): Promise<GlassDesign> {
  const design = ex.make();
  try {
    const res = await fetch(new URL(ex.reference, document.baseURI));
    if (res.ok) design.reference = { dataUrl: await fileToDataUrl(await res.blob()), name: ex.name, notes: ex.notes };
  } catch {
    /* offline or missing asset: the example still works without its photo */
  }
  return design;
}

export const exampleById = (id: string) => EXAMPLES.find((e) => e.id === id);
