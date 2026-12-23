/** Shown when this site has no database or keys behind it, so nobody can sign in. */
export function NotOpenYet() {
  return (
    <div role="status" className="sheet sheet-yellow mt-6 p-4">
      <p className="font-semibold">Accounts aren&apos;t available right now</p>
      <p className="mt-1">This site isn&apos;t connected to its account service, so you can&apos;t sign up or sign in. It&apos;s not something you can fix from here. Please try again later.</p>
    </div>
  );
}
