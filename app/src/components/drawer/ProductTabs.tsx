import { useEffect, useState } from "react";
import type { ExportersResult, Meta, Shock } from "@ripple/shared";
import { splitIndustryId } from "@ripple/shared";
import type { RippleClient } from "../../api/client";
import { OtherExporters } from "../exporters/OtherExporters";

/**
 * HS code the Other exporters tab describes: the shocked product, or the
 * exporter's product in the shocked sector. Every product in the catalog has
 * exporter data (data/model/exporters.json); null means no tab.
 */
export function productForShock(shock: Shock, meta: Meta): string | null {
  if (shock.kind === "product") return shock.product;
  const { country, sector } = splitIndustryId(shock.source);
  return meta.products.find((p) => p.exporter === country && p.sourceSector === sector)?.hs6 ?? null;
}

function useLoaded<T>(load: (() => Promise<T>) | null): { data: T | null; error: string | null } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  useEffect(() => {
    if (!load) return undefined;
    let alive = true;
    setState({ data: null, error: null });
    load()
      .then((data) => alive && setState({ data, error: null }))
      .catch((cause: unknown) => alive && setState({ data: null, error: cause instanceof Error ? cause.message : "Could not load." }));
    return () => {
      alive = false;
    };
    // The loader closes over the client and product, which are in the caller's key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load === null]);
  return state;
}

export function ExportersTab({ client, product }: { client: RippleClient; product: string }) {
  const { data, error } = useLoaded<ExportersResult>(() => client.getExporters(product));
  if (error) return <div className="placeholder-tab">{error}</div>;
  if (!data) return <div className="placeholder-tab">Loading exporters…</div>;
  return (
    <div className="drawer-scroll">
      <OtherExporters data={data} />
    </div>
  );
}
