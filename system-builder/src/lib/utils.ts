import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { TechnicalService } from "./types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getVenueTechnicalCapabilityIds(venue: any): string[] {
  if (!venue) return [];
  const raw =
    venue.included_services ??
    venue.includedServices ??
    venue.technicalServices ??
    venue.technical_services ??
    [];
  return Array.isArray(raw) ? raw.map((id: any) => String(id)) : [];
}

export function getVenueTechnicalCapabilities(
  venue: any,
  technicalServices: TechnicalService[] = [],
): TechnicalService[] {
  const supportedIds = getVenueTechnicalCapabilityIds(venue);
  if (supportedIds.length === 0) return [];
  const serviceById = new Map(
    technicalServices.map((service) => [String(service.id), service]),
  );
  return supportedIds
    .map((id) => serviceById.get(id))
    .filter((service): service is TechnicalService => Boolean(service));
}

export const OFFICIAL_LETTER_ACCEPT =
  ".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function validateOfficialLetterFile(file: File): string | null {
  const lower = (file.name || "").toLowerCase();
  if (!lower.endsWith(".pdf") && !lower.endsWith(".doc") && !lower.endsWith(".docx")) {
    return "Unsupported file format. Please attach a PDF or Word document (.pdf, .doc, .docx).";
  }
  const maxBytes = 10 * 1024 * 1024; // 10 MB
  if (file.size > maxBytes) {
    return `File is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Please attach a PDF or Word document under 10 MB.`;
  }
  return null;
}

export function getDocumentFormatLabel(filename?: string | null): string {
  const lower = (filename || "").toLowerCase();
  if (lower.endsWith(".docx")) return "WORD (.DOCX)";
  if (lower.endsWith(".doc")) return "WORD (.DOC)";
  if (lower.endsWith(".pdf")) return "PDF";
  return "DOCUMENT";
}
