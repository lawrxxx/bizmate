import type { Business } from "@/lib/types";
import { AreaField, TextField } from "./action-form";

export function BusinessFields({ value, email }: { value?: Business; email?: string }) {
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField name="name" label="Business name" defaultValue={value?.name} required maxLength={120} />
        <TextField name="industry" label="Type of business" placeholder="Bakery, plumber, yoga studio" defaultValue={value?.industry} required maxLength={120} />
      </div>
      <AreaField name="description" label="What do you do?" hint="In your own words. We use this in everything we make for you." defaultValue={value?.description} required maxLength={2000} />
      <AreaField name="customers" label="Who are your customers?" optional className="min-h-20" defaultValue={value?.customers} maxLength={600} />
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField name="location" label="Where are you based?" optional placeholder="Leith, Edinburgh" defaultValue={value?.location} maxLength={160} />
        <TextField name="website" label="Current website" optional inputMode="url" defaultValue={value?.website} maxLength={300} />
        <TextField name="contact_email" label="Email for your customers" optional type="email" hint="We may put this on your website" defaultValue={value?.contact_email || email} />
        <TextField name="contact_phone" label="Phone for your customers" optional type="tel" hint="We may put this on your website" defaultValue={value?.contact_phone} maxLength={60} />
      </div>
    </>
  );
}
