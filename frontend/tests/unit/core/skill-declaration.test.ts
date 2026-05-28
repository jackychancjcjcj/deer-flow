import { describe, expect, it } from "vitest";

import {
  filterSkillsForSlashMenu,
  formatSkillDeclaration,
  getSkillDisplayName,
  parseSkillDeclaration,
  stripSkillDeclaration,
} from "@/core/skills/declaration";
import type { Skill } from "@/core/skills/type";

const baseSkill = {
  category: "custom",
  description: "",
  enabled: true,
  license: "",
} satisfies Omit<Skill, "name">;

describe("skill declaration helpers", () => {
  it("parses slash skill declarations", () => {
    expect(
      parseSkillDeclaration("/skill:location-trade-area-diagnosis 分析天河"),
    ).toEqual({
      skillName: "location-trade-area-diagnosis",
      prompt: "分析天河",
      prefix: "/skill",
    });
  });

  it("parses mention skill declarations", () => {
    expect(
      parseSkillDeclaration("@location-site-selection-evaluation 评估候选点"),
    ).toEqual({
      skillName: "location-site-selection-evaluation",
      prompt: "评估候选点",
      prefix: "@",
    });
  });

  it("formats and strips declarations", () => {
    expect(formatSkillDeclaration("llm-wiki-knowledge")).toBe(
      "/skill:llm-wiki-knowledge ",
    );
    expect(stripSkillDeclaration("/skill:llm-wiki-knowledge 查指标口径")).toBe(
      "查指标口径",
    );
  });

  it("uses friendly display names for location insight skills", () => {
    expect(getSkillDisplayName("location-trade-area-diagnosis")).toBe(
      "商圈经营诊断",
    );
  });

  it("filters enabled skills by friendly name and internal name", () => {
    const skills: Skill[] = [
      {
        ...baseSkill,
        name: "location-trade-area-diagnosis",
        description: "商圈客流",
      },
      {
        ...baseSkill,
        name: "location-site-selection-evaluation",
        description: "候选点",
      },
      {
        ...baseSkill,
        enabled: false,
        name: "disabled-skill",
      },
    ];

    expect(filterSkillsForSlashMenu(skills, "商圈").map((s) => s.name)).toEqual(
      ["location-trade-area-diagnosis"],
    );
    expect(filterSkillsForSlashMenu(skills, "site").map((s) => s.name)).toEqual(
      ["location-site-selection-evaluation"],
    );
  });
});
