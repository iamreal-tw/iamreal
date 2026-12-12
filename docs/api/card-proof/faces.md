## `GET /api/v1/faces`

The faces a card can be drawn with (#687), as the screens of choosing one
show them: every face of the list, the categories and the row under
"你的島民證明" (#736, 定了的, 19 and 20). Which categories there are, in what order, and
which faces the row has are data the server gives, so they change without a
new app.

- Response `200`:

  ```json
  {"faces":[{"code":"black-bear","name":"台灣黑熊","credit":"以 AI 繪製","credit_url":null,"thumbnail":"/face-img/<SHA-256>.360.png","designer":"official","series":"s-x3p8d0qa","designer_sees_use":false,"product_id":null,"sale_end_date":null}],
   "series":[{"code":"s-x3p8d0qa","name":"海棠花玻璃","designer":"official"}],
   "categories":[{"code":"popular","name":"熱門","faces":["black-bear"]},
                 {"code":"new-listings","name":"新上架","faces":["black-bear"]},
                 {"code":"animals","name":"台灣的動物","faces":["black-bear"]}],
   "row":["black-bear"]}
  ```

  - `faces`: every face listed now, in ascending order of `code`. `code` is
    the face's code, a face ID (`spec/scope.md`, "Face ID"), which
    `face-preview` takes;
    `name` and `credit` are its name and who made it, as the card page
    writes them; `credit_url` is where the credit leads, an `https:`
    address, or `null`. A public designer record supplies the
    `@username` credit and Threads profile URL for that designer;
    `thumbnail` is the path on this site of a picture of
    the face, 360 by 227 pixels, a PNG, with no words on it. The path serves
    the same image while any listed face uses the picture (`Cache-Control:
    public, max-age=86400, must-revalidate`). `designer`
    and `series` are which designer's the face is and the series it is in, as the
    public list of faces writes them ("Public files", `faces/index.jsonl`;
    #919): `designer` is the public number of a designer's account (`ds-`
    and 8 lowercase letters or digits), and the faces with the same number
    are one designer's; or it is `official`, for a face this project
    provides, which no designer made (the pages write "島民證明提供"); `series` is a series' code or
    `null`. Both are `null` for a face listed before they were written
    down. `designer_sees_use` is a boolean. It is true for a listed
    designer's face, and false for project-provided faces, including older
    ones with no designer number. When true, show the notice before a
    cardholder applies the face. The designer can see the account names
    and proof links for proofs whose cardholders chose the face and still
    display it. Clients treat an absent field as false.
    `product_id` is the store item that unlocks this face. `sale_end_date`
    is its last day on sale in Taiwan, inclusive, as `YYYY-MM-DD`.
    Both are null for a free face. Treat missing fields as null. A purchase
    remains usable after the sale ends. Older clients may ignore the fields
    but cannot apply a paid face without the purchase credential.
  - `series`: the series that have a face listed now, in ascending order
    of `code`, each with its `code`, its `name` as it is now and its
    `designer`. The faces of a series are those of `faces` with its code in
    `series`. A series' name may change; its code, its `designer` and which
    faces are in it do not.
  - `categories`: in the order they are shown, each with its code, its
    name, and the codes of its faces in the order they are shown. A face can
    be in several. A category with no face listed now is left out. The
    server's first category is `popular`,
    "熱門", by how many cards are drawn with the face now, the largest
    number first; of faces with the same number, the one listed last is
    first, then by `code`. A card is counted for the face it chose last
    (`card-face`) while it gives its place on some platform to an account;
    a card that chose none is counted for no face, whichever the default
    is. The numbers are as they are when the list is asked, and are in no
    answer; while the server is filling its tables again from the proof
    log, every number is taken as 0.
    The server also makes `new-listings`, "新上架", shown after `popular`
    when an eligible face has been listed in the last 30 days, including
    exactly 30 days ago. It includes faces this project provides and uses the most
    recent listing time for a relisted face. It shows at most 30 faces,
    newest first, then by `code` when times are equal. Both codes are
    reserved by the server. Both categories omit faces in `politics`
    (#1054). The maintainer creates and manages that category like any
    other category. Its fixed code is `politics`, and its name is set by
    the maintainer. Its faces can still appear in other maintainer categories
    and in the row. Removing a face from `politics` makes it eligible for
    both of those categories again. The reserved category `support`
    ("支持島民證明") follows them and lists paid faces by code, including
    those no longer on sale.
  - `row`: the codes of the faces of the row under "你的島民證明", in order.
  - A face that was unlisted is in none of them; the cards that chose it
    are drawn with the default face.
  - Until #913 each face had a key `likes` and so had the answer, beside
    `faces`: the numbers of a feature that was removed. A client reads the
    answer without them.
- The same for every device: `Cache-Control: public, max-age=300`, so a face
  listed or unlisted shows within five minutes.
- Errors: `429` `rate_limited`, counted with the public reads; `503` `busy`
  ("Rules for every endpoint").

What the device does with it: shows the row and the categories as they are
given, in that order, with the thumbnails; a code in `categories` or `row`
that is not in `faces` is left out. The server decides which face a card is
drawn with.

- **A field it does not know**, in the response or in a face or a category:
  the device ignores it.
