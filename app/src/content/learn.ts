// S11 Learn panels: limitations, how it's calculated, data and method, glossary.
import metaData from "../../../data/model/meta.json";
import { DILUTION_LIMITATION, END_LABELS, LEARN_RIPPLE_TEXT, REGIONS_GLOSSARY, dataSourceDetail, formatShare, formatUsd, shockPeriod } from "@ripple/shared";
import type { ScenarioResults } from "@ripple/shared";

interface MetaFile {
  link_threshold: number;
  display_threshold: number;
  run_date: string;
  data: { name: string; edition?: string; year?: number; file?: string; licence: string; credit: string }[];
  rows: { links: { count: number; display_count: number } };
}
const meta = metaData as unknown as MetaFile;

// ---------- Limitations ----------

export type BiasDirection = "overstates" | "understates" | "either way" | "missing";

export interface Limitation {
  id: string;
  title: string;
  text: string;
  bias: BiasDirection;
  /** Which way it biases results, in plain words. */
  biasText: string;
}

export const LIMITATIONS: Limitation[] = [
  {
    id: "time",
    title: "Simple time model",
    text: "Ripple has a shock length and days of stock, but no prices and no restocking. When the shock ends, supply comes back at once everywhere.",
    bias: "understates",
    biasText: "Understates the loss slightly: real buyers also run short while they rebuild their stock after the shock.",
  },
  {
    id: "stock",
    title: "Days of stock are US values",
    text: "Factory sectors use US Census stock levels, raw materials and construction a 39-day benchmark, services 3 days for inputs from services, utilities and transport (and 39 days for goods they buy). US values stand in for every country. A supplier's own stock of finished goods is not counted. Where paths with different stock meet, Ripple averages their windows.",
    bias: "overstates",
    biasText: "Other countries likely hold more stock, so ripples outside the US may be too fast. Ripples may also start a little early. Edit the days in Assumptions.",
  },
  {
    id: "substitution",
    title: "Substitution is unknown",
    text: "Nobody knows how much of a lost input buyers can replace. Ripple shows a range instead of one number.",
    bias: "either way",
    biasText: "The low end assumes inputs can be swapped. The high end assumes critical inputs can't be. Reality sits in between.",
  },
  {
    id: "pruning",
    title: "Link pruning",
    text: `Ripple keeps links of at least ${formatShare(meta.link_threshold, 1)} of a buyer's inputs. Smaller links are dropped.`,
    bias: "understates",
    biasText: "Understates the effect slightly: the kept links carry about 83% of the full-table effect in the Taiwan check.",
  },
  {
    id: "averages",
    title: "Industry averages",
    text: "Each industry buys the same mix of inputs from a supplier whatever the product. A product's effect depends on our end-use assumption.",
    bias: "either way",
    biasText: "A firm that uses more or less of an input than its industry average is hit differently.",
  },
  { ...DILUTION_LIMITATION },
  {
    id: "year",
    title: "Data year 2024",
    text: "The data is from 2024, before the 2025 events.",
    bias: "missing",
    biasText: "Shifts in trade since 2024 are not in the numbers.",
  },
  {
    id: "mirror",
    title: "BACI mirror data and Taiwan as code 490",
    text: "BACI product flows come from importer and exporter reports. CEPII reports Taiwan under code 490, \"Other Asia, nes\".",
    bias: "either way",
    biasText: "Some flows may be missing or reported by one side only, and code 490 is a proxy for Taiwan.",
  },
  {
    id: "bridge",
    title: "Magnets are mapped to C25 by the official bridge",
    text: "The official bridge maps HS 850511 to ICIO sector C25. This is an assumption: magnets are a small part of that sector.",
    bias: "either way",
    biasText: "The sector mapping sets which industry supplies the magnets and whose buyers weight the end use.",
  },
  {
    id: "gas",
    title: "The high end is a worst case",
    text: "In 2022, forecasts that assumed gas could not be replaced predicted a 12% collapse of German industry. Energy-intensive output fell about 20%, but researchers found no substantive cascade (Moll, Schularick and Zachmann 2023).",
    bias: "overstates",
    biasText: "Because the model is static, the high end is a worst case. This holds for the magnets high end too.",
  },
];

// ---------- How it's calculated ----------

export interface CalcSection {
  title: string;
  text: string;
}

export interface HowCalculated {
  title: string;
  sections: CalcSection[];
  /** Notes from the engine, such as the runaway guard. Shown as is. */
  notes: string[];
}

export function howCalculated(results: ScenarioResults): HowCalculated {
  const { engine, ring, notes } = results;
  const guard = notes.some((n) => /runaway|only in rounds 1 to 3/i.test(n));
  return {
    title: "How it's calculated",
    sections: [
      {
        title: "The shock",
        text: "You cut a share of one source's exports. The direct hit is the value of the cut flows. Final demand losses count in the direct hit but do not spread further.",
      },
      {
        title: "Time",
        text: `The shock lasts ${results.totals.durationDays} days. Each buyer first uses its stock of the lost input, so it runs short only after that many days. Every step uses its own stock, so a loss that travels far starts late and lasts short. Every number is output lost during ${shockPeriod(results.totals.durationDays)}.`,
      },
      {
        title: "Days of stock",
        text: "For a factory sector, days of stock are the materials it holds (the average of the end of 2023 and the end of 2024) divided by the materials it uses per day (US Census, 2024). Each value is Measured (from data for that sector), Benchmark (a published general figure: 39 days for raw materials and construction) or Assumption (a labeled choice: 3 days for services, and for electricity, water and transport, which cannot be stocked; Hallegatte 2012 allows at most three days for such supplies). Service and utility buyers hold 3 days of inputs from services, utilities and transport, and the 39-day benchmark for inputs from goods suppliers. Chips: 40 days (Normal, 2019) or 5 days (Thin, 2021 shortage). US values stand in for every country. Other countries likely hold more, so ripples outside the US may be too fast. A supplier's own stock of finished goods is not counted, so ripples may start a little early.",
      },
      {
        title: "The first step",
        text: "Each buyer of the shocked supply loses inputs equal to the cut share of what it bought. Part of this can be swapped, set by the substitution share (default 0).",
      },
      {
        title: `Low end: ${END_LABELS.low}`,
        text: "A buyer's output falls by the value of the inputs it lost, up to its total output.",
      },
      {
        title: `High end: ${END_LABELS.high}`,
        text: "For a critical input, the buyer's output falls by the share of that input it lost, if that share is larger than the low end. Critical inputs are set by pair of supplier sector and buyer sector. The defaults are Ripple's judgment.",
      },
      {
        title: "Next steps",
        text: `A buyer that loses output sells less to its own buyers, so the loss spreads step by step. Ripple repeats until the added loss is tiny or 30 steps pass. This run took ${engine.roundsLow} steps at the low end and ${engine.roundsHigh} at the high end.`,
      },
      {
        title: "Where it runs",
        text:
          engine.kind === "cypher"
            ? `Each step is a Cypher query in this scenario's Relate file. Every step is saved as a Round node you can query in the Cypher tab.${
                results.totals.thresholdUsd > 0
                  ? ` Losses of ${formatUsd(results.totals.thresholdUsd)} or less are counted but not passed on, to keep runs fast.`
                  : " This run passed every loss on (exact)."
              }`
            : "This scenario was made before the Cypher engine, so its numbers come from the TypeScript engine and cover a full year with no stock.",
      },
      {
        title: "Paths",
        text: `At the low end, the dollars a path carries are the first-step shortfall per day, times the share of each seller's output sold along the path, times the days the end of the path is short. The graph draws the top paths, which carry ${formatShare(ring.shownShare)} of the effect (low end).`,
      },
      {
        title: "Safety rule",
        text: guard
          ? "In this run more than 25% of industries reached a full loss at the high end, so Ripple applied the critical rule only in steps 1 to 3."
          : "If more than 25% of industries reach a full loss at the high end, Ripple applies the critical rule only in steps 1 to 3. This did not happen in this run.",
      },
      {
        title: "The ripple graph",
        text: LEARN_RIPPLE_TEXT,
      },
      {
        title: "Hidden exposure and the sorts",
        text: "An industry is hit through others when at least half of its low-end loss arrives at step 2 or later. Trade screening only sees direct buyers, so it misses these industries. Sort results by Loss in USD, by Share of own output (the loss as a share of what the industry makes during the shock), by Hidden exposure (the USD that arrives at step 2 or later), or by High end.",
      },
      {
        title: "Scenario settings",
        text: "One panel holds the shock, the key questions for it (days of stock, substitution, which industries stop) and Advanced values. Set by you shows only while a value differs from its default. Run makes a new scenario with a readable name and plays the ripple. An agent can read and change the same settings through the API in docs/settings-api.md.",
      },
      {
        title: "Delete and export",
        text: "Scenario files you made can be deleted from the file list after you confirm. Presets cannot be deleted. Export downloads the Relate file and shows where it is on disk.",
      },
    ],
    notes,
  };
}

// ---------- Data and method ----------

export interface DataRow {
  item: string;
  detail: string;
  licence: string;
}

export interface DataMethod {
  title: string;
  rows: DataRow[];
  notes: string[];
}

function sourceRow(name: string): { item: string; detail: string; licence: string } {
  const s = meta.data.find((d) => d.name.startsWith(name));
  if (!s) throw new Error(`meta.json has no source starting with ${name}`);
  return { item: s.name, detail: dataSourceDetail(s.edition, s.year, s.credit), licence: s.licence };
}

export function dataAndMethod(): DataMethod {
  const links = meta.rows.links;
  return {
    title: "Data and method",
    rows: [
      sourceRow("OECD Inter-Country"),
      sourceRow("CEPII BACI"),
      sourceRow("UNSD"),
      {
        item: "Natural Earth (world map)",
        detail: "Natural Earth, 1:110m, via the world-atlas package.",
        licence: "Public domain",
      },
      {
        item: "Days of stock",
        detail: "US Census Bureau, Annual Integrated Economic Survey 2023 and 2024 (materials inventories, cost of materials), via FRED. Chips: US Department of Commerce, semiconductor supply chain survey (2022). Benchmark: Guasch and Kogan (2003). Services: ARIO model convention.",
        licence: "Public domain (Census); cited",
      },
      {
        item: "Link threshold",
        detail: `Links of at least ${formatShare(meta.link_threshold, 1)} of the buyer's inputs: ${links.count.toLocaleString("en-US")} links. Links of at least ${formatShare(meta.display_threshold)} are drawn in graphs and paths: ${links.display_count.toLocaleString("en-US")} links.`,
        licence: "Ripple's choice",
      },
    ],
    notes: [
      "Taiwan is shown as \"Taiwan\". The ICIO label is \"Chinese Taipei\". BACI reports Taiwan as code 490, \"Other Asia, nes\".",
      "Rare earth magnets (HS 850511) are mapped to ICIO sector C25 by the official bridge.",
      "C26 holds all computer, electronic and optical products, not only chips.",
      `Data build run on ${meta.run_date}. All values are current USD.`,
    ],
  };
}

// ---------- Glossary ----------

export interface GlossaryEntry {
  term: string;
  meaning: string;
  example: string;
}

export const GLOSSARY: GlossaryEntry[] = [
  {
    term: "Stress test",
    meaning: "A what-if run that asks what breaks if a supply stops.",
    example: "What happens to car makers if Taiwan's chip exports drop?",
  },
  {
    term: "Shock",
    meaning: "The cut you apply: who exports, which industry or product, how much, and to whom.",
    example: "China cuts rare earth magnet exports by 74% to all countries.",
  },
  {
    term: "Scenario",
    meaning: "A shock plus its assumptions and results, saved as one Relate file.",
    example: "taiwan-chips-40.rl holds the Taiwan chips shock and its results.",
  },
  {
    term: "Baseline",
    meaning: "The scenario you compare a fix against: the result with no fix.",
    example: "The Taiwan scenario before any supply is moved.",
  },
  {
    term: "1st step",
    meaning: "Output lost by industries that buy directly from the shocked supply.",
    example: "Chinese electronics buy chips from Taiwan and lose output at once.",
  },
  {
    term: "2nd step",
    meaning: "Output lost by industries that buy from a 1st-step industry.",
    example: "Chinese car makers buy electronics from Chinese electronics makers.",
  },
  {
    term: "3rd step and later steps",
    meaning: "Output lost one or more steps further along the chain.",
    example: "A German car maker buys parts from Chinese car makers.",
  },
  {
    term: "Hit through others",
    meaning: "A hit where most of the effect comes from later steps.",
    example: "A car maker that never buys from Taiwan but buys from industries that do.",
  },
  {
    term: "Critical input",
    meaning: "An input a buyer can't replace in the short run. At the high end, losing it cuts output by the share lost.",
    example: "Magnets for motor vehicles, or electronics for machinery.",
  },
  {
    term: "Supply path",
    meaning: "A chain of industries along which a loss travels, with the share of the effect it carries.",
    example: "Taiwan electronics, then Chinese electronics, then German motor vehicles.",
  },
  { term: REGIONS_GLOSSARY.term, meaning: REGIONS_GLOSSARY.meaning, example: REGIONS_GLOSSARY.example },
  {
    term: "Reallocation",
    meaning: "Moving supply from one buyer to another to test a fix.",
    example: "Move supply from Chinese electronics to German motor vehicles.",
  },
  {
    term: "Substitution share",
    meaning: "The share of a lost input that buyers can replace, from 0 to 1.",
    example: "A share of 0.3 means buyers replace 30% of what they lost.",
  },
  {
    term: "Multiplier",
    meaning: "The whole effect divided by the direct hit. Defined here only; V1 does not show it as a headline.",
    example: "A multiplier of 2 means the whole effect is twice the direct hit.",
  },
];
