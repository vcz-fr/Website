import navigationJson from "../data/navigation.json";
import portfolioJson from "../data/portfolio.json";
import resumeJson from "../data/resume.json";
import socialJson from "../data/social.json";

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
    /** public/assets/img/portfolio/<image>.avif */
    image: number;
    link: { url: string; follow: boolean };
}
export interface Resume {
    language: string;
    file: string;
    "last-modified": number;
}

export const navigation: Record<Section, NavItem[]> = navigationJson;
export const portfolio: PortfolioItem[] = portfolioJson;
export const resumes: Resume[] = resumeJson;
export const social: { linkedin?: string; github?: string } = socialJson;
