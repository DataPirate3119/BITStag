/** Turn a Supabase/Postgres error into a sentence a person can act on. */
export function friendlyDbError(error: { code?: string; message?: string } | null | undefined): string {
  if (!error) return "Something went wrong. Try again.";
  switch (error.code) {
    case "23514":
      // Our own limit triggers raise 23514 with a readable message.
      return error.message && !/violates check constraint/.test(error.message)
        ? error.message
        : "That value is not allowed. Check its length and format.";
    case "23505":
      return "You already added that.";
    case "42501":
      return "You can't change that.";
    case "22023":
      return "That format is not valid.";
    default:
      return "Could not save. Check your connection and try again.";
  }
}
