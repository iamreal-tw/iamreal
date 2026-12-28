## `GET /api/v1/faces`

The faces offered without an ordinal limit (#687, #1904), their categories
and the order the maintainer sets for "瀏覽卡面". The server supplies the
categories and their order, so they can change without a new app.

Faces with `max_ordinal` appear in no part of the response, including the
row and the `popular` and `new-listings` categories. Clients fetch them
through [`limited-faces`](limited-faces.md).

- Response `200`:

  ```json
  {"faces":[{"code":"black-bear","name":"台灣黑熊","credit":"以 AI 繪製","credit_url":null,"thumbnail":"/face-img/<SHA-256>.360.png","designer":"official","designer_sees_use":false}],
   "categories":[{"code":"popular","name":"熱門","faces":["black-bear"]},
                 {"code":"new-listings","name":"新上架","faces":["black-bear"]},
                 {"code":"animals","name":"台灣的動物","faces":["black-bear"]}],
   "row":["black-bear"]}
  ```

  - `faces`: every listed face that is offered and has no ordinal limit,
    in ascending order of `code`. A face whose offering is stopped (`GLOSSARY.md`,
    停止提供) is in no part of the answer: the cards that have it are
    still drawn with it (`card-state`, the card's page and its link
    preview), and no other card can choose it (`card-face`). `code` is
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
    identifies the project (`official`) or a designer (`ds-` followed by
    eight lowercase letters or digits). `designer_sees_use` is true for
    submitted faces and false for official faces. When true, show the notice before a
    cardholder applies the face. The designer can see the account names
    and proof links for proofs whose cardholders chose the face and still
    display it. Clients treat an absent field as false.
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
    both server categories again.
  - `row`: face codes in the order set under "「瀏覽卡面」最前面五張" in
    the admin. The server uses this order only for the first five faces in
    "全部" on "瀏覽卡面". It takes the first five available faces, so the
    list can be longer than five. If fewer than five are available, the
    newest remaining faces fill the gaps.
  - A face that was unlisted is in none of them; the cards that chose it
    are drawn with the default face.
  - Until #913 each face had a key `likes` and so had the answer, beside
    `faces`: the numbers of a feature that was removed. A client reads the
    answer without them.
- The same for every device: `Cache-Control: public, max-age=300`, so a face
  listed or unlisted shows within five minutes.
- Errors: `429` `rate_limited`, counted with the public reads; `503` `busy`
  ("Rules for every endpoint").

What the device does with it: shows the categories in the order they are
given, with the thumbnails. The response still includes `row` for older
web clients. As of #2094 the web client no longer reads it. The apps do
not use it (#2045, #2046). A code in `categories` or `row` that is not in
`faces` is left out. The server decides which face a card is drawn with.

- **A field it does not know**, in the response or in a face or a category:
  the device ignores it.
