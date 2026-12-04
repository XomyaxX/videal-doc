import { redirect } from "next/navigation";

// «Мудборд» — режим (kind=board) раздела «Холст»; короткий адрес → /canvas.
export default function MoodboardRedirect() {
  redirect("/canvas");
}
