import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { SEO_SITE_URL } from "@/lib/seo";
import { JOBS, JOB_KEYS, type JobKey } from "@/lib/staffTeam";
import { buildTeamEmail, type TeamUpdate } from "@/lib/teamUpdates";

interface Props {
  subject: string;
  message: string;
  updates: TeamUpdate[];
  job: JobKey;
  onJob: (job: JobKey) => void;
}

/** The email as someone with this job receives it, made by the same code that sends it. */
export function TeamEmailPreview({ subject, message, updates, job, onJob }: Props) {
  const { data: businessName = "DreamNest" } = useQuery({
    queryKey: ["team-email-business-name"],
    queryFn: async () => {
      const { data } = await supabase.from("business_settings").select("business_name").limit(1).maybeSingle();
      return data?.business_name || "DreamNest";
    },
  });
  const email = useMemo(
    () => buildTeamEmail({ subject, message, updates, job, name: "Name", siteUrl: SEO_SITE_URL, businessName }),
    [subject, message, updates, job, businessName],
  );

  return (
    <section aria-label="Preview" className="overflow-hidden rounded-md border">
      <div className="space-y-2 border-b p-3">
        <h2 className="text-sm font-semibold">What each job receives</h2>
        <div role="group" aria-label="Show the email for" className="flex flex-wrap gap-2">
          {JOB_KEYS.map((key) => (
            <Button key={key} type="button" size="sm" variant={key === job ? "default" : "outline"} aria-pressed={key === job} onClick={() => onJob(key)}>
              {JOBS[key].label}
            </Button>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">
          {email.count === 0
            ? "None of the chosen updates concerns this job, so these people get no email."
            : <>{email.count} update{email.count === 1 ? "" : "s"}. Subject: {email.subject || "(empty)"}</>}
        </p>
      </div>
      {email.count > 0 && <iframe title={`Email for ${JOBS[job].label}`} sandbox="" srcDoc={email.html} className="h-[640px] w-full bg-white" />}
    </section>
  );
}
