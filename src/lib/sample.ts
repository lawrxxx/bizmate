import type { Business } from "./types";

/** A made-up business and job, so nobody has to describe a real one to try the demo. */
export const SAMPLE_BUSINESS = {
  name: "Alder Bakery", industry: "Bakery", location: "Leith, Edinburgh", website: "", contact_phone: "",
  description: "A small neighbourhood bakery. We bake sourdough, rolls and buns by hand every morning and sell them over the counter.",
  customers: "People who live nearby, and a few cafes",
  contact_email: "hello@alderbakery.example", // .example can never be a real address
};
export const SAMPLE_REQUEST = "We need a website for our bakery that tells our story, shows what we bake and explains how to find us.";

export const isSampleBusiness = (b: Pick<Business, "contact_email">) => b.contact_email === SAMPLE_BUSINESS.contact_email;
export const isSampleJob = (j: { request: string }) => j.request.trim() === SAMPLE_REQUEST;
