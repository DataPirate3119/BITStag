import Link from "next/link";
import { Avatar } from "@/components/graph/Avatar";
import { type Post, postDate } from "@/lib/posts";
import styles from "./posts.module.css";

/** One post as a print: who, the photo, then the caption on a sand strip. */
export function PostPrint({
  post,
  photoUrl,
  avatarUrl,
  linkPhoto = false,
}: {
  post: Post;
  photoUrl: string | null;
  avatarUrl: string | null;
  linkPhoto?: boolean;
}) {
  const name = post.author.name ?? "Someone on campus";
  /* eslint-disable @next/next/no-img-element -- short-lived signed URLs */
  const img = photoUrl ? (
    <img className={styles.photo} src={photoUrl} alt={post.caption ? `Photo: ${post.caption.slice(0, 120)}` : `Photo shared by ${name}`} />
  ) : null;
  /* eslint-enable @next/next/no-img-element */
  return (
    <figure className={styles.print}>
      <div className={styles.printHead}>
        <Avatar name={name} url={avatarUrl} />
        <Link href={`/u/${post.author.id}`}>{post.is_mine ? "You" : name}</Link>
        <small>
          {post.visibility === "linked" ? "Linked only, " : ""}
          {postDate(post.created_at)}
        </small>
      </div>
      {linkPhoto ? <Link href={`/p/${post.id}`}>{img}</Link> : img}
      <figcaption className={styles.strip}>{post.caption ?? ""}</figcaption>
    </figure>
  );
}
