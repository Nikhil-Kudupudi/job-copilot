import { describe, expect, test } from "vitest";
import { checkBullets } from "../src/writing.js";

const content = (bullets, projects = []) => ({
  summary: "Data Engineer with 2.5+ years building cloud-native ETL pipelines.",
  experience: [{ company: "Northwind Analytics", title: "Data Engineer", bullets }],
  projects
});

const kinds = (findings) => findings.map((f) => f.kind);

describe("verb repetition", () => {
  test("flags two bullets opening with the same verb", () => {
    const found = checkBullets(
      content(["Built a matching pipeline on AWS.", "Built dashboards for stakeholders."])
    );
    expect(kinds(found)).toContain("verb-repeat");
    // The message names the LEMMA ("build"), not the surface form, because
    // that is what makes Built and Building one finding rather than two.
    expect(found.find((f) => f.kind === "verb-repeat").message).toMatch(/build/i);
  });

  test("flags Built and Building as the same verb -- the lemma is what matters", () => {
    const found = checkBullets(
      content(["Built a matching pipeline on AWS.", "Building dashboards for stakeholders."])
    );
    expect(kinds(found)).toContain("verb-repeat");
  });

  test("does not flag genuinely different opening verbs", () => {
    expect(
      kinds(checkBullets(content(["Built a pipeline.", "Delivered dashboards."])))
    ).not.toContain("verb-repeat");
  });

  test("stays quiet across five distinct verbs", () => {
    const found = checkBullets(
      content([
        "Raised accuracy from 95% to 99.9%.",
        "Cut turnaround from 2 weeks to 24 hours.",
        "Reduced mismatch rates by 20%.",
        "Lowered compute costs versus a 128 GB instance.",
        "Delivered dashboards that turned results into KPIs."
      ])
    );
    expect(kinds(found)).not.toContain("verb-repeat");
  });

  test("ignores secondary verbs -- two bullets may both say 'using'", () => {
    const found = checkBullets(
      content([
        "Raised accuracy using probabilistic matching.",
        "Cut turnaround using an automated pipeline."
      ])
    );
    expect(kinds(found)).not.toContain("verb-repeat");
  });

  test("ignores the summary, which cannot repeat itself across bullets", () => {
    const model = content(["Built a pipeline."]);
    model.summary = "Built a career on data platforms.";
    expect(kinds(checkBullets(model))).not.toContain("verb-repeat");
  });

  test("covers project lines alongside experience bullets", () => {
    const found = checkBullets(
      content(["Built a matching pipeline."], [
        { name: "SEC EDGAR", tech: [], bullet: "Built a medallion pipeline over the SEC API." }
      ])
    );
    expect(kinds(found)).toContain("verb-repeat");
  });
});

describe("numeral consistency", () => {
  test("flags a spelled-out number when other bullets use digits", () => {
    const found = checkBullets(
      content([
        "Raised accuracy across 20M+ records.",
        "Cut turnaround from two weeks to 24 hours."
      ])
    );
    const finding = found.find((f) => f.kind === "numeral-style");
    expect(finding).toBeDefined();
    expect(finding.message).toMatch(/two/i);
  });

  test("stays quiet when every bullet uses digits", () => {
    const found = checkBullets(
      content(["Raised accuracy to 99.9%.", "Cut turnaround to 24 hours."])
    );
    expect(kinds(found)).not.toContain("numeral-style");
  });

  test("stays quiet when every bullet spells numbers out -- consistency is the rule", () => {
    const found = checkBullets(
      content(["Raised accuracy across twenty records.", "Cut turnaround to two hours."])
    );
    expect(kinds(found)).not.toContain("numeral-style");
  });
});

describe("robustness", () => {
  test.each([null, undefined, {}, { experience: [] }])("returns [] for %p", (input) => {
    expect(checkBullets(input)).toEqual([]);
  });

  test("survives a role with no bullets array", () => {
    expect(checkBullets({ experience: [{ company: "X", title: "Y" }] })).toEqual([]);
  });

  test("every finding names where it came from", () => {
    const found = checkBullets(content(["Built a pipeline.", "Built dashboards."]));
    for (const f of found) expect(f.where).toBeTruthy();
  });
});
