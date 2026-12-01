// src/app/cash/giving/page.tsx
import { CashGivingForm } from "./cash-giving-form";

export const dynamic = "force-dynamic";

export default function CashGivingPage() {
  return (
    <div className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto max-w-2xl">
        <h1 className="text-2xl font-bold text-foreground">Cash Giving Form</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The cash your church received for BENMP this month: select your church, enter the
          total in your local currency, and list the names of the people who gave in cash.
          If more cash comes in later in the month, send the form again; each submission is
          added to the month&apos;s total.
        </p>
        <div className="mt-6">
          <CashGivingForm />
        </div>
      </div>
    </div>
  );
}
