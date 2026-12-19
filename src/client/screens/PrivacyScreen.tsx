import type { ReactNode } from "react";
import { waitingTimeoutMinutes } from "../../shared/pot-settings.ts";
import {
  ExternalLink,
  LegalArticle,
  LegalBullets,
  LegalDocument,
  LegalList,
  LegalText,
} from "../components/Legal.tsx";
import { legal } from "../lib/legal.ts";

function Entry({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="mt-2">
      <dt className="font-bold">{term}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

// 表でなく定義リストにするのは、幅360pxの画面で、表が横にはみ出すため
function Destination({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="mt-4 rounded-2xl border border-ink/30 p-4 text-sm leading-relaxed">
      <h3 className="font-bold">{name}</h3>
      <dl>{children}</dl>
    </div>
  );
}

export function PrivacyScreen() {
  return (
    <LegalDocument
      title="プライバシーポリシー"
      enactedOn={legal.enactedOn}
      intro={`${legal.operatorName}（以下「運営者」といいます。）は、「没鍋（ぼつなべ）」（以下「本サービス」といいます。）における、ユーザーの個人情報の取扱いについて、以下のとおり、プライバシーポリシー（以下「本ポリシー」といいます。）を定めます。`}
    >
      <LegalArticle title="第1条（個人情報）">
        <LegalText>
          「個人情報」とは、個人情報保護法にいう「個人情報」を指すものとし、生存する個人に関する情報であって、当該情報に含まれる氏名、メールアドレスその他の記述等により特定の個人を識別できる情報を指します。本ポリシーでは、個人情報に当たらない利用状況の情報についても、あわせて定めます。
        </LegalText>
      </LegalArticle>

      <LegalArticle title="第2条（取得する情報と取得方法）">
        <LegalText>運営者が、本サービスで取得する情報は、次のとおりです。</LegalText>
        <dl className="mt-2 text-sm leading-relaxed">
          <Entry term="ログインするとき">
            GitHub または Google
            から、メールアドレス、アカウントの表示名、アイコン画像のURLを取得します。表示名は、設定の画面で変更できます。アクセストークンなど、これらのサービスのAPIを使うための情報は、保存しません。
          </Entry>
          <Entry term="ログインしたあと（自動で取得するもの）">
            IPアドレス、ブラウザや端末の種類（User-Agent）、ログイン状態を保つための識別情報（Cookie）を取得し、ログイン状態の記録と一緒に保存します。
          </Entry>
          <Entry term="ゲストとして利用するとき">
            ニックネームと、鍋への参加を識別するための情報（Cookie）を取得します。
          </Entry>
          <Entry term="ユーザーが入力するもの">
            札の内容（タイトル、一言説明、没になった理由）と、表示名、ニックネームです。
          </Entry>
          <Entry term="鍋を遊ぶとき">
            鍋の設定、持ち込んだ手札、味付けの投票、AIが作った一品、参加の記録を取得します。
          </Entry>
          <Entry term="利用回数の制限のために使うもの">
            短い時間に大量の通信が来ないよう、IPアドレスを、通信の回数を数えるために使います。
          </Entry>
          <Entry term="アクセス解析のために使うもの">
            Google
            アナリティクスにより、閲覧した画面の種類などを取得します。詳しくは、第6条に定めます。
          </Entry>
        </dl>
      </LegalArticle>

      <LegalArticle title="第3条（個人情報を収集・利用する目的）">
        <LegalText>運営者が、個人情報を収集・利用する目的は、次のとおりです。</LegalText>
        <LegalBullets>
          <li>
            本サービスの提供・運営のため（ログイン、鍋の進行、札の保存、一品の作成、履歴の表示を含みます。）
          </li>
          <li>ユーザーからのお問い合わせに回答するため（本人確認を行うことを含みます。）</li>
          <li>メンテナンス、重要なお知らせなど、必要に応じたご連絡のため</li>
          <li>
            利用規約に違反したユーザーや、不正・不当な目的で本サービスを利用しようとするユーザーの特定をし、ご利用をお断りするため
          </li>
          <li>不正利用の防止、障害の調査、利用回数の制限など、本サービスの安全を確保するため</li>
          <li>ユーザーに、ご自身の情報の閲覧や変更を行っていただくため</li>
          <li>本サービスの利用状況を分析し、改善するため</li>
          <li>上記の利用目的に付随する目的</li>
        </LegalBullets>
      </LegalArticle>

      <LegalArticle title="第4条（利用目的の変更）">
        <LegalList>
          <li>
            運営者は、利用目的が変更前と関連性を有すると合理的に認められる場合に限り、個人情報の利用目的を変更するものとします。
          </li>
          <li>
            利用目的の変更を行った場合には、変更後の目的について、運営者所定の方法により、ユーザーに通知し、または本サービス上に公表するものとします。
          </li>
        </LegalList>
      </LegalArticle>

      <LegalArticle title="第5条（個人情報の第三者提供）">
        <LegalList>
          <li>
            運営者は、次に掲げる場合を除いて、あらかじめユーザーの同意を得ることなく、第三者に個人情報を提供することはありません。
            <LegalBullets>
              <li>法令に基づく場合</li>
              <li>
                人の生命、身体または財産の保護のために必要がある場合であって、本人の同意を得ることが困難であるとき
              </li>
              <li>
                国の機関もしくは地方公共団体またはその委託を受けた者が、法令の定める事務を遂行することに対して協力する必要がある場合であって、本人の同意を得ることにより、当該事務の遂行に支障を及ぼすおそれがあるとき
              </li>
            </LegalBullets>
          </li>
          <li>
            前項の定めにかかわらず、次に掲げる場合には、当該情報の提供先は第三者に該当しないものとします。
            <LegalBullets>
              <li>
                運営者が、利用目的の達成に必要な範囲内において、個人情報の取扱いの全部または一部を委託する場合
              </li>
              <li>合併その他の事由による事業の承継に伴って、個人情報が提供される場合</li>
            </LegalBullets>
          </li>
        </LegalList>
      </LegalArticle>

      <LegalArticle title="第6条（外部のサービスへの情報の送信）">
        <LegalText>
          本サービスは、次の外部のサービスを利用しており、それぞれに、次の情報を送信します。これらの事業者は、それぞれ下に記した国に所在し、日本国外（アメリカ合衆国のほか、事業者が拠点を置く国や地域）で、情報を取り扱うことがあります。
        </LegalText>

        <Destination name="OpenAI（AIによる一品の作成と、内容の検査）">
          <Entry term="事業者の所在国">アメリカ合衆国</Entry>
          <Entry term="送信する情報">
            引かれた札の内容（タイトル、一言説明、没になった理由）、選ばれた味付け、AIが作った一品の文章を送信します。ユーザーの名前、メールアドレス、ユーザーID、鍋の識別子は、送信しません。
          </Entry>
          <Entry term="利用目的">
            札の内容を一品にまとめること、および、札と一品に不適切な内容が含まれていないかを自動で検査すること。
          </Entry>
          <Entry term="取扱い">
            運営者は、OpenAIに送信した内容を、OpenAI側に保存しない設定にしています。OpenAIの公式の説明によれば、API経由で送信された内容は、本人の明示的な同意がない限り、AIの学習に使われません。ただし、不正利用の監視のために、送信した内容が、最長30日間保持されることがあります。詳しくは、
            <ExternalLink href="https://developers.openai.com/api/docs/guides/your-data">
              OpenAIのデータの取扱いに関する説明
            </ExternalLink>
            をご確認ください。
          </Entry>
        </Destination>

        <Destination name="Cloudflare（本サービスの提供基盤）">
          <Entry term="事業者の所在国">アメリカ合衆国</Entry>
          <Entry term="送信する情報">
            本サービスで取り扱うすべての情報（アカウント情報、札、鍋の状態、鍋の記録、通信の情報）を、本サービスの動作のために、処理・保存します。
          </Entry>
          <Entry term="利用目的">
            本サービスの配信、通信の処理、データの保存を、委託すること。
          </Entry>
        </Destination>

        <Destination name="Google（Google アナリティクス）">
          <Entry term="事業者の所在国">アメリカ合衆国</Entry>
          <Entry term="送信する情報">
            閲覧した画面の種類（「参加の画面」「履歴の画面」のような画面の区分。招待URLや鍋の識別子そのものは送りません。）、画面の題名、外部のサイトから来た場合の、そのサイトのオリジン、Cookieによる識別子、ブラウザや端末の情報を送信します。IPアドレスなど、Googleが通信から自動で取得する情報もあります。札の内容、ニックネーム、表示名、メールアドレスは、送信しません。
          </Entry>
          <Entry term="利用目的">本サービスの利用状況を把握し、改善するため。</Entry>
          <Entry term="取扱い">
            広告向けの機能（Googleシグナル、広告のパーソナライズ）は使いません。取得した情報の保持期間は、最短の2か月に設定します。Googleによる情報の取扱いは、
            <ExternalLink href="https://policies.google.com/technologies/partner-sites">
              Google のサービスを使用するサイトやアプリから収集した情報の Google による使用
            </ExternalLink>
            をご確認ください。送信を望まない場合は、
            <ExternalLink href="https://tools.google.com/dlpage/gaoptout">
              Google アナリティクス オプトアウト アドオン
            </ExternalLink>
            を利用するか、ブラウザの設定でCookieを無効にしてください。
          </Entry>
        </Destination>

        <Destination name="GitHub・Google（ログイン）">
          <Entry term="事業者の所在国">アメリカ合衆国</Entry>
          <Entry term="送信する情報">
            ログインするときに、ユーザーのブラウザが、選んだサービス（GitHub または
            Google）に接続します。運営者から、これらのサービスに、ユーザーの情報を送ることはありません。
          </Entry>
          <Entry term="利用目的">アカウントの確認（ログイン）のため。</Entry>
        </Destination>
      </LegalArticle>

      <LegalArticle title="第7条（Cookieなどの利用）">
        <LegalText>本サービスは、次のCookieを利用します。</LegalText>
        <LegalBullets>
          <li>
            ログイン状態を保つためのCookie（有効期間は7日間です。本サービスを使い続けている間は、延びます。）
          </li>
          <li>
            ゲストとして鍋に参加していることを識別するためのCookie（鍋ごとに作られ、24時間で期限が切れます。）
          </li>
          <li>
            Google
            アナリティクスによる、利用状況の分析のためのCookie（「_ga」と、「_ga_」で始まる名前のものです。）
          </li>
        </LegalBullets>
        <LegalText>
          ブラウザの設定でCookieを無効にすると、ログインや鍋への参加など、本サービスの一部が利用できなくなります。
        </LegalText>
      </LegalArticle>

      <LegalArticle title="第8条（情報の保存期間）">
        <LegalBullets>
          <li>アカウント情報と、手札置き場の札は、削除の請求があるまで保存します（第11条）。</li>
          <li>
            ログイン状態の記録（IPアドレス、User-Agentを含みます。）は、有効期間（7日間。利用し続けると延びます。）が切れたあとも、削除されるまで残ることがあります。
          </li>
          <li>
            鍋の中の情報（手札、投票、誰が誰の手札から引いたか、AIが作った一品など）は、一時的なものです。開始されない鍋は、作成から
            {waitingTimeoutMinutes}
            分で、開始された鍋は、最長24時間で削除します。結果が出た鍋は、全員が結果の画面を離れてから5分後、または結果が出てから1時間後に閉じ、そのときに削除します。
          </li>
          <li>ゲストの札は、ログインして引き継がない限り、鍋が閉じたときに削除します。</li>
          <li>
            ログインしたユーザーが参加した鍋は、履歴のために、一品の内容（名前、一言、構想、主な機能など）と、その鍋で、そのユーザーの札が使われた場合の、その札の内容を、記録として保存します。ほかの参加者の札は、記録に含めません。記録は、削除の請求があるまで保存します。
          </li>
          <li>
            本サービスの提供に利用している外部の事業者（Cloudflareなど）は、通信の記録（IPアドレスなど）を、それぞれの定めに従って保持することがあります。ゲストとして利用した場合も同じです。運営者は、この記録の保存期間を定めることができません。
          </li>
          <li>Google アナリティクスで取得した情報は、2か月間保持します。</li>
        </LegalBullets>
      </LegalArticle>

      <LegalArticle title="第9条（安全管理）">
        <LegalText>
          運営者は、個人情報の漏えい、滅失または毀損の防止その他の安全管理のために、必要かつ適切な措置を講じます。通信は、暗号化（HTTPS）して行います。また、手札の中身は、持ち主以外には送信しない仕組みにしています。
        </LegalText>
      </LegalArticle>

      <LegalArticle title="第10条（個人情報の開示）">
        <LegalText>
          運営者は、本人から個人情報の開示を求められたときは、本人に対し、遅滞なくこれを開示します。ただし、開示することにより次のいずれかに該当する場合は、その全部または一部を開示しないこともあり、開示しない決定をした場合には、その旨を遅滞なく通知します。開示にあたっての手数料は、いただきません。
        </LegalText>
        <LegalBullets>
          <li>本人または第三者の生命、身体、財産その他の権利利益を害するおそれがある場合</li>
          <li>運営者の業務の適正な実施に著しい支障を及ぼすおそれがある場合</li>
          <li>その他、法令に違反することとなる場合</li>
        </LegalBullets>
      </LegalArticle>

      <LegalArticle title="第11条（個人情報の訂正および削除）">
        <LegalList>
          <li>
            ユーザーは、運営者の保有する自己の個人情報が誤った情報である場合には、運営者が定める手続により、運営者に対して、個人情報の訂正、追加または削除（以下「訂正等」といいます。）を請求することができます。表示名は、設定の画面で、ご自身で変更できます。
          </li>
          <li>
            運営者は、ユーザーから前項の請求を受けて、その請求に応じる必要があると判断した場合には、遅滞なく、当該個人情報の訂正等を行うものとします。
          </li>
          <li>
            運営者は、前項の規定に基づき訂正等を行った場合、または訂正等を行わない旨の決定をしたときは、遅滞なく、これをユーザーに通知します。
          </li>
          <li>
            アカウントの削除（退会）の請求は、第14条のお問い合わせ窓口に、ログインに使ったメールアドレス（GitHub
            または Google
            に登録しているもの）から連絡する方法で行ってください。ログインに使ったメールアドレスが分からない場合や、別のメールアドレスから連絡する場合は、ログインに使ったサービスの名前や表示名など、本人であることを確認できる情報を添えてください。運営者は、本人確認のために、追加の情報をお尋ねすることがあります。
          </li>
        </LegalList>
      </LegalArticle>

      <LegalArticle title="第12条（個人情報の利用停止等）">
        <LegalList>
          <li>
            運営者は、本人から、個人情報が、利用目的の範囲を超えて取り扱われているという理由、または不正の手段により取得されたものであるという理由により、その利用の停止または消去（以下「利用停止等」といいます。）を求められた場合には、遅滞なく必要な調査を行います。
          </li>
          <li>
            前項の調査結果に基づき、その請求に応じる必要があると判断した場合には、遅滞なく、当該個人情報の利用停止等を行います。
          </li>
          <li>
            運営者は、前項の規定に基づき利用停止等を行った場合、または利用停止等を行わない旨の決定をしたときは、遅滞なく、これをユーザーに通知します。
          </li>
          <li>
            前2項にかかわらず、利用停止等に多額の費用を要する場合その他利用停止等を行うことが困難な場合であって、ユーザーの権利利益を保護するために必要な、これに代わるべき措置をとれる場合は、この代替策を講じるものとします。
          </li>
        </LegalList>
      </LegalArticle>

      <LegalArticle title="第13条（プライバシーポリシーの変更）">
        <LegalList>
          <li>
            本ポリシーの内容は、法令その他本ポリシーに別段の定めのある事項を除いて、ユーザーに通知することなく、変更することができるものとします。重要な変更を行う場合は、本サービス上で告知します。
          </li>
          <li>
            運営者が別途定める場合を除いて、変更後のプライバシーポリシーは、本サービス上に掲載したときから効力を生じるものとします。
          </li>
        </LegalList>
      </LegalArticle>

      <LegalArticle title="第14条（お問い合わせ窓口）" id="inquiry">
        <LegalText>本ポリシーに関するお問い合わせは、下記の窓口までお願いいたします。</LegalText>
        <dl className="mt-2 text-sm leading-relaxed">
          <Entry term="運営者">{legal.operatorName}</Entry>
          <Entry term="Eメールアドレス">
            <a href={`mailto:${legal.contactEmail}`} className="underline">
              {legal.contactEmail}
            </a>
          </Entry>
        </dl>
      </LegalArticle>
    </LegalDocument>
  );
}
