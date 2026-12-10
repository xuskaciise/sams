-- Adds the "HTML & CSS only" language for coding assessments.
ALTER TYPE "CodingLanguage" ADD VALUE IF NOT EXISTS 'HTML_CSS' BEFORE 'HTML_CSS_JS';
