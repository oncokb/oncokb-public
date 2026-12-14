import java.nio.file.Files;
import java.nio.file.Paths;

import org.apache.catalina.connector.Connector;
import org.apache.catalina.startup.Tomcat;

/** Runs the enterprise WAR using the Tomcat classes bundled with webapp-runner. */
public class CoreTomcat {
    public static void main(String[] args) throws Exception {
        Files.createDirectories(Paths.get(args[0], "webapps"));
        Tomcat tomcat = new Tomcat();
        tomcat.setBaseDir(args[0]);

        // Tomcat's NIO connector can fail to set SO_LINGER on macOS with Java 8.
        Connector connector = new Connector("org.apache.coyote.http11.Http11Nio2Protocol");
        connector.setPort(Integer.parseInt(args[1]));
        connector.setProperty("address", "127.0.0.1");
        connector.setProperty("bindOnInit", "false");
        tomcat.setConnector(connector);

        tomcat.addWebapp("", args[2]);
        tomcat.start();
        tomcat.getServer().await();
    }
}
