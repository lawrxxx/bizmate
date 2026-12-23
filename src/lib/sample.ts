import type { Business } from "./types";

/** A made-up business and job, so nobody has to describe a real one to try the demo. */
export const SAMPLE_BUSINESS = {
  name: "Fennel Row", industry: "Restaurant", location: "Leith, Edinburgh", website: "", contact_phone: "",
  description: "A new neighbourhood restaurant, opening soon. Thirty seats, an open kitchen, and a short menu of vegetables and fish that changes with the season.",
  customers: "People who live nearby, and couples and small groups out for dinner",
  contact_email: "hello@fennelrow.example", // .example can never be a real address
};
export const SAMPLE_REQUEST = "We're opening a restaurant and need a website that tells our story, shows the kind of food we cook and explains how to find us.";

export const isSampleBusiness = (b: Pick<Business, "contact_email">) => b.contact_email === SAMPLE_BUSINESS.contact_email;
export const isSampleJob = (j: { request: string }) => j.request.trim() === SAMPLE_REQUEST;
