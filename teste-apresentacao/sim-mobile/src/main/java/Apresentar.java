// Faz o papel da Inji Mobile: usa a mesma biblioteca (inji-openid4vp 1.0.0-rc.1) e assina os bytes
// entregues pela biblioteca como o app faz (shared/openID4VP/OpenID4VPHelper.ts: assina dataToSign cru, ES256/EdDSA).
// Uso: mvn -q compile exec:java -Dexec.args="<url openid4vp://authorize?...> credencial.json titular-chave.json <queryId>"
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nimbusds.jose.jwk.ECKey;
import io.mosip.openID4VP.OpenID4VP;
import io.mosip.openID4VP.authorizationRequest.Verifier;
import io.mosip.openID4VP.authorizationRequest.WalletConfig;
import io.mosip.openID4VP.authorizationResponse.unsignedVPToken.UnsignedVPToken;
import io.mosip.openID4VP.authorizationResponse.vpTokenSigningResult.VPTokenSigningResult;
import io.mosip.openID4VP.constants.FormatType;
import io.mosip.openID4VP.verifier.VerifierResponse;
import io.mosip.openID4VP.wallet.Credential;

import java.io.File;
import java.security.Signature;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static io.mosip.openID4VP.authorizationRequest.WalletConfigDefaultsKt.*;

public class Apresentar {
    public static void main(String[] a) throws Exception {
        String url = a[0];
        ObjectMapper om = new ObjectMapper();
        @SuppressWarnings("unchecked")
        Map<String, Object> vc = om.readValue(new File(a[1]), Map.class);
        Map<?, ?> chave = om.readValue(new File(a[2]), Map.class);
        String queryId = a.length > 3 ? a[3] : "credencial_academica";

        // verificador pré-registrado, como na lista de confiáveis da carteira
        Verifier verificador = new Verifier("poc-verificador",
                List.of("https://emissor.poc.test/v1/verify/v2/vp-submission/direct-post"), null, true);
        WalletConfig cfg = new WalletConfig(getDefaultVpFormatsSupported(), getDefaultClientIdPrefixesSupported(),
                getDefaultSignatureAlgorithmSupported(), getDefaultEncryptionAlgorithmSupported(),
                getDefaultEncryptionMethodSupported(), getDefaultResponseTypeSupported(), true,
                List.of(verificador), true);

        OpenID4VP ovp = new OpenID4VP("sim-mobile", cfg);
        ovp.authenticateVerifier(url);
        System.out.println("pedido validado pela biblioteca");

        List<UnsignedVPToken> tokens = ovp.constructUnsignedVPToken(
                Map.of(queryId, List.of(new Credential(FormatType.LDP_VC, vc, "vc-1"))));

        var priv = ECKey.parse(om.writeValueAsString(chave.get("jwk"))).toECPrivateKey();
        List<VPTokenSigningResult> assinaturas = new ArrayList<>();
        for (UnsignedVPToken t : tokens) {
            byte[] dados = t.getDataToSign();
            System.out.printf("token %s: formato=%s alg=%s dataToSign=%d bytes, contém '.'=%s%n", t.getId(), t.getFormat(),
                    t.getSignatureAlgorithm(), dados.length, new String(dados, java.nio.charset.StandardCharsets.ISO_8859_1).contains("."));
            if (!"ES256".equals(t.getSignatureAlgorithm())) throw new IllegalStateException("harness só assina ES256");
            // mesmo que createSignatureECR1 do app: ECDSA P-256/SHA-256 sobre os bytes crus, assinatura r||s
            Signature s = Signature.getInstance("SHA256withECDSAinP1363Format");
            s.initSign(priv);
            s.update(dados);
            byte[] assinatura = s.sign();
            if (System.getenv("ADULTERAR") != null) assinatura[5] ^= 1;  // teste negativo: prova do titular inválida
            assinaturas.add(new VPTokenSigningResult(t.getId(), assinatura));
        }

        VerifierResponse r = ovp.sendVPResponseToVerifier(assinaturas);
        System.out.println("resposta do verificador: HTTP " + r.getStatusCode() + " " + r.getAdditionalParams());
    }
}
