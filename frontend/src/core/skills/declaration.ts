import type { Skill } from "./type";

const DISPLAY_NAME_OVERRIDES: Record<string, string> = {
  "chuanliu-business-analysis": "川流业务分析",
  "llm-wiki-knowledge": "LLM Wiki 知识检索",
  "location-network-cannibalization-optimization": "网点覆盖与蚕食优化",
  "location-site-selection-evaluation": "选址评估",
  "location-trade-area-diagnosis": "商圈经营诊断",
  "location-visitor-funnel-attribution": "到访漏斗与增量归因",
};

export type SkillDeclaration = {
  skillName: string;
  prompt: string;
  prefix: "/skill" | "@";
};

export function parseSkillDeclaration(text: string): SkillDeclaration | null {
  const trimmed = text.trimStart();
  const slashMatch = /^\/skill:([^\s]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (slashMatch?.[1]) {
    return {
      skillName: slashMatch[1],
      prompt: slashMatch[2]?.trimStart() ?? "",
      prefix: "/skill",
    };
  }

  const mentionMatch = /^@([^\s]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (mentionMatch?.[1]) {
    return {
      skillName: mentionMatch[1],
      prompt: mentionMatch[2]?.trimStart() ?? "",
      prefix: "@",
    };
  }

  return null;
}

export function formatSkillDeclaration(skillName: string): string {
  return `/skill:${skillName} `;
}

export function stripSkillDeclaration(text: string): string {
  return parseSkillDeclaration(text)?.prompt ?? text;
}

export function getSkillDisplayName(skillOrName: Skill | string): string {
  const name = typeof skillOrName === "string" ? skillOrName : skillOrName.name;
  if (DISPLAY_NAME_OVERRIDES[name]) {
    return DISPLAY_NAME_OVERRIDES[name];
  }
  return name
    .replace(/^location-/, "")
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function getSkillCategoryLabel(skill: Skill): string {
  if (skill.category === "custom") {
    return "个人";
  }
  if (skill.category === "public") {
    return "系统";
  }
  return skill.category;
}

export function normalizeSlashSkillQuery(query: string): string {
  const lowerQuery = query.toLowerCase();
  if ("skill".startsWith(lowerQuery)) {
    return "";
  }
  if (lowerQuery.startsWith("skill:")) {
    return query.slice("skill:".length).toLowerCase();
  }
  return lowerQuery;
}

export function filterSkillsForSlashMenu(
  skills: Skill[],
  query: string,
): Skill[] {
  return skills
    .filter((skill) => skill.enabled)
    .filter((skill) => {
      if (!query) {
        return true;
      }
      const haystack =
        `${skill.name} ${getSkillDisplayName(skill)} ${skill.description} ${skill.category}`.toLowerCase();
      return haystack.includes(query);
    })
    .sort((a, b) =>
      getSkillDisplayName(a).localeCompare(getSkillDisplayName(b)),
    );
}
