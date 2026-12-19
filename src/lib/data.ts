import { parse } from "yaml";
import navigationYml from "../data/navigation.yml?raw";
import portfolioYml from "../data/portfolio.yml?raw";
import resumeYml from "../data/resume.yml?raw";
import socialYml from "../data/social.yml?raw";

export type Section = "home" | "apps" | "blog";
export interface NavItem {
    name: string;
    url: string;
    text: string;
    icon: string | null;
}
export interface PortfolioItem {
    name: string;
    description: string;
    image: { id: number; exts: string[] };
    link: { url: string; follow: boolean };
}
export interface Resume {
    language: string;
    file: string;
    "last-modified": number;
}

export const navigation: Record<Section, NavItem[]> = parse(navigationYml);
export const portfolio: PortfolioItem[] = parse(portfolioYml);
export const resumes: Resume[] = parse(resumeYml);
export const social: { linkedin?: string; github?: string } = parse(socialYml);
