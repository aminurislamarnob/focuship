import { FocusApp } from "@/components/FocusApp";
import { JsonLd, organization } from "@/components/JsonLd";
import { pageMetadata } from "@/lib/seo";

const DESCRIPTION =
  "Capture prompts, AI responses and follow-up questions, organized by project. Saved locally in your browser.";

export const metadata = pageMetadata({
  title: "Notes",
  description: DESCRIPTION,
  path: "/notes",
  noindex: true,
});

/** The Notes tab as a page of its own: prompts, responses, nested questions and notes by project. */
export default function NotesPage() {
  return (
    <FocusApp heading="Notes" intro={DESCRIPTION} intent={{ tab: "notes" }}>
      <JsonLd nodes={[organization()]} />
    </FocusApp>
  );
}
